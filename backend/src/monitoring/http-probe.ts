import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { EnvironmentVariables } from '../config/env.validation.js';
import {
  SafeTarget,
  UrlSafetyService,
} from '../common/url-safety/url-safety.service.js';
import type { ProbeOutcome } from './health-rules.js';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
export const PROBE_USER_AGENT = 'PMP-Monitor/1.0 (+health check)';

type HopResult =
  | { ok: true; statusCode: number; location: string | undefined }
  | { ok: false; error: string };

/**
 * Performs one health check safely.
 *
 * - Re-runs the SSRF check right now (DNS may have changed since the URL was saved).
 * - Connects ONLY to the vetted IP: a custom `lookup` pins the socket to the
 *   address that passed the check, so a second, different DNS answer
 *   (DNS rebinding) is never used. TLS still verifies the certificate for the
 *   real host name.
 * - Follows redirects manually, re-checking every hop the same way.
 * - Never downloads the body: the socket is closed once headers arrive.
 * - One deadline covers DNS, connect, TLS, redirects and headers.
 */
@Injectable()
export class HttpProbe {
  private readonly timeoutMs: number;
  private readonly maxRedirects: number;

  constructor(
    private readonly safety: UrlSafetyService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.timeoutMs = config.get('MONITOR_TIMEOUT_MS', { infer: true });
    this.maxRedirects = config.get('MONITOR_MAX_REDIRECTS', { infer: true });
  }

  async probe(rawUrl: string): Promise<ProbeOutcome> {
    const started = performance.now();
    const deadline = Date.now() + this.timeoutMs;
    let url = rawUrl;

    for (let hop = 0; ; hop++) {
      let target: SafeTarget;
      try {
        target = await this.safety.assertSafe(url);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unsafe URL';
        return failure(hop === 0 ? reason : `Redirect refused: ${reason}`);
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0)
        return failure(`Timed out after ${this.timeoutMs} ms`);

      const result = await this.request(target, remaining);
      if (!result.ok) return failure(result.error);

      if (
        REDIRECTS.has(result.statusCode) &&
        result.location &&
        hop < this.maxRedirects
      ) {
        url = new URL(result.location, target.url).toString();
        continue;
      }
      return {
        statusCode: result.statusCode,
        responseTimeMs: Math.round(performance.now() - started),
        error: null,
      };
    }
  }

  private request(target: SafeTarget, timeoutMs: number): Promise<HopResult> {
    const address = target.addresses[0];
    const family = isIP(address) || 4;
    // Pin the connection to the vetted address (handles both lookup call styles).
    const lookup = ((
      _host: string,
      options: { all?: boolean },
      callback: (...args: unknown[]) => void,
    ) => {
      if (options?.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    }) as unknown as LookupFunction;

    const client = target.url.protocol === 'https:' ? https : http;
    return new Promise<HopResult>((resolve) => {
      let settled = false;
      const done = (r: HopResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };

      const req = client.request(
        target.url,
        {
          method: 'GET',
          agent: false, // fresh connection per check: nothing reused across hosts
          lookup,
          headers: { 'user-agent': PROBE_USER_AGENT, accept: '*/*' },
        },
        (res) => {
          done({
            ok: true,
            statusCode: res.statusCode ?? 0,
            location: res.headers.location,
          });
          res.destroy(); // headers are all we need
        },
      );
      const timer = setTimeout(() => {
        req.destroy(new Error(`Timed out after ${this.timeoutMs} ms`));
      }, timeoutMs);
      req.on('error', (err) => done({ ok: false, error: describeError(err) }));
      req.end();
    });
  }
}

function failure(error: string): ProbeOutcome {
  return { statusCode: null, responseTimeMs: null, error: error.slice(0, 500) };
}

function describeError(err: Error & { code?: string }): string {
  switch (err.code) {
    case 'ECONNREFUSED':
      return 'Connection refused';
    case 'ECONNRESET':
      return 'Connection reset by the server';
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'Host unreachable';
    case 'ETIMEDOUT':
      return 'Connection timed out';
    case 'CERT_HAS_EXPIRED':
      return 'TLS certificate has expired';
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return 'TLS certificate does not match the host name';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return 'TLS certificate is self-signed';
    default:
      return err.message || 'Request failed';
  }
}
