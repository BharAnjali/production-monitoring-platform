import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import { buildBlockedRanges } from './blocked-ranges.js';

export const DNS_LOOKUP = Symbol('DNS_LOOKUP');

/** Resolves a host name to every IP address it currently points to. */
export type DnsLookup = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

export const defaultDnsLookup: DnsLookup = (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
];
const DNS_TIMEOUT_MS = 3000;

export type SafeTarget = { url: URL; addresses: string[] };

export class UnsafeUrlError extends BadRequestException {}

/**
 * Server-Side Request Forgery (SSRF) guard for user-supplied monitoring URLs.
 *
 * Checking the string is not enough: a public-looking name can resolve to
 * 127.0.0.1 or the cloud metadata address. So the host is resolved and EVERY
 * resulting address must be public. The monitoring engine (Phase 4) calls this
 * again right before each request and connects only to the vetted addresses,
 * which also defeats DNS rebinding and redirects to internal hosts.
 */
@Injectable()
export class UrlSafetyService {
  private readonly blocked = buildBlockedRanges();
  private readonly allowPrivate: boolean;

  constructor(
    @Inject(DNS_LOOKUP) private readonly dnsLookup: DnsLookup,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.allowPrivate = config.get('MONITOR_ALLOW_PRIVATE_TARGETS', {
      infer: true,
    });
  }

  /** Parses and normalizes the URL, rejecting anything the monitor must not call. */
  parse(raw: string): URL {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw new UnsafeUrlError(
        'Enter a full URL, for example https://api.example.com/health',
      );
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new UnsafeUrlError('Only http and https URLs can be monitored');
    }
    if (url.username || url.password) {
      throw new UnsafeUrlError(
        'Remove the user name and password from the URL',
      );
    }
    if (!url.hostname) throw new UnsafeUrlError('The URL needs a host name');
    url.hash = ''; // fragments are never sent to servers
    return url;
  }

  /** Full check: syntax, host name rules, and every resolved address. */
  async assertSafe(raw: string): Promise<SafeTarget> {
    const url = this.parse(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase(); // [::1] -> ::1

    if (this.allowPrivate) {
      return { url, addresses: isIP(host) ? [host] : await this.resolve(host) };
    }

    if (
      host === 'localhost' ||
      BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))
    ) {
      throw new UnsafeUrlError(
        'This URL points to an internal host and cannot be monitored',
      );
    }
    // WHATWG URL already normalized tricks like http://2130706433 or http://0x7f.1
    // into dotted IPv4, so a literal address is checked directly.
    const addresses = isIP(host) ? [host] : await this.resolve(host);
    for (const address of addresses) {
      if (this.isBlocked(address)) {
        throw new UnsafeUrlError(
          'This URL resolves to a private or internal address and cannot be monitored',
        );
      }
    }
    return { url, addresses };
  }

  isBlocked(address: string): boolean {
    const family = isIP(address);
    if (family === 4) return this.blocked.check(address, 'ipv4');
    if (family === 6) {
      const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
      if (mapped) return this.blocked.check(mapped[1], 'ipv4');
      return this.blocked.check(address, 'ipv6');
    }
    return true; // not an IP at all: refuse
  }

  private async resolve(host: string): Promise<string[]> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const results = await Promise.race([
        this.dnsLookup(host),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('timeout')),
            DNS_TIMEOUT_MS,
          );
        }),
      ]);
      if (results.length === 0) throw new Error('no addresses');
      return results.map((r) => r.address);
    } catch {
      throw new UnsafeUrlError(`The host name "${host}" could not be resolved`);
    } finally {
      clearTimeout(timer);
    }
  }
}
