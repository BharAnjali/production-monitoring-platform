import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { UrlSafetyService } from '../common/url-safety/url-safety.service.js';
import { HttpProbe } from './http-probe.js';

/**
 * A real local HTTP server plays the monitored service. The safety guard is
 * stubbed: "*.good.test" names are vetted to 127.0.0.1 (proving the probe
 * connects to the vetted IP, since these names do not exist in real DNS);
 * anything containing "internal" is refused like an SSRF target.
 */
let server: http.Server;
let port: number;
const hits: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.headers.host}${req.url}`);
    const path = req.url ?? '/';
    if (path === '/ok') return res.writeHead(200).end('fine');
    if (path === '/fail') return res.writeHead(503).end();
    if (path === '/slow')
      return void setTimeout(() => res.writeHead(200).end(), 300);
    if (path === '/hang') return; // never answers
    if (path === '/redirect-ok')
      return res.writeHead(302, { location: '/ok' }).end();
    if (path === '/redirect-internal')
      return res
        .writeHead(302, { location: `http://internal.example:${port}/ok` })
        .end();
    if (path === '/loop')
      return res.writeHead(302, { location: '/loop' }).end();
    if (path === '/big') {
      res.writeHead(200);
      const chunk = Buffer.alloc(64 * 1024, 'x');
      const write = () => res.write(chunk) && setImmediate(write);
      return write();
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => (hits.length = 0));

const safety = {
  assertSafe: vi.fn(async (raw: string) => {
    const url = new URL(raw);
    if (url.hostname.includes('internal')) {
      throw new BadRequestException(
        'This URL resolves to a private or internal address and cannot be monitored',
      );
    }
    return { url, addresses: ['127.0.0.1'] };
  }),
} as unknown as UrlSafetyService;

const probeWith = (timeoutMs = 2000, maxRedirects = 3) =>
  new HttpProbe(safety, {
    get: (k: string) => (k === 'MONITOR_TIMEOUT_MS' ? timeoutMs : maxRedirects),
  } as unknown as ConfigService<EnvironmentVariables, true>);

const at = (path: string) => `http://svc.good.test:${port}${path}`;

describe('HttpProbe', () => {
  it('reports status and response time, connecting to the vetted IP', async () => {
    const r = await probeWith().probe(at('/ok'));
    expect(r).toMatchObject({ statusCode: 200, error: null });
    expect(r.responseTimeMs).toBeGreaterThanOrEqual(0);
    expect(hits).toEqual([`svc.good.test:${port}/ok`]); // Host header kept, socket pinned
  });

  it('returns server errors as status codes (classified later)', async () => {
    expect(await probeWith().probe(at('/fail'))).toMatchObject({
      statusCode: 503,
      error: null,
    });
  });

  it('measures slow responses', async () => {
    const r = await probeWith().probe(at('/slow'));
    expect(r.responseTimeMs).toBeGreaterThanOrEqual(280);
  });

  it('times out a server that never answers', async () => {
    const started = Date.now();
    const r = await probeWith(300).probe(at('/hang'));
    expect(r).toMatchObject({
      statusCode: null,
      error: 'Timed out after 300 ms',
    });
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('follows a safe redirect, checking each hop', async () => {
    const r = await probeWith().probe(at('/redirect-ok'));
    expect(r.statusCode).toBe(200);
    expect(hits).toEqual([
      `svc.good.test:${port}/redirect-ok`,
      `svc.good.test:${port}/ok`,
    ]);
  });

  it('refuses a redirect to an internal address and never connects to it', async () => {
    const r = await probeWith().probe(at('/redirect-internal'));
    expect(r.statusCode).toBeNull();
    expect(r.error).toMatch(/^Redirect refused: .*private or internal/);
    expect(hits).toEqual([`svc.good.test:${port}/redirect-internal`]);
  });

  it('stops after the redirect limit', async () => {
    const r = await probeWith(2000, 2).probe(at('/loop'));
    expect(r.statusCode).toBe(302);
    expect(hits).toHaveLength(3); // first request + 2 redirects
  });

  it('refuses an unsafe URL before any connection', async () => {
    const r = await probeWith().probe(`http://internal.example:${port}/ok`);
    expect(r.error).toMatch(/private or internal/);
    expect(hits).toHaveLength(0);
  });

  it('reports a refused connection', async () => {
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));
    const r = await probeWith().probe(`http://svc.good.test:${closedPort}/`);
    expect(r).toMatchObject({ statusCode: null, error: 'Connection refused' });
  });

  it('does not download the body', async () => {
    const r = await probeWith(1000).probe(at('/big')); // endless body
    expect(r).toMatchObject({ statusCode: 200, error: null });
  });
});
