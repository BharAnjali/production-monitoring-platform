import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import {
  DnsLookup,
  UnsafeUrlError,
  UrlSafetyService,
} from './url-safety.service.js';

/** Fake DNS: maps host names to addresses so tests never touch the network. */
const fakeDns =
  (table: Record<string, string[]>): DnsLookup =>
  async (host) => {
    const addrs = table[host];
    if (!addrs) throw new Error('ENOTFOUND');
    return addrs.map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    }));
  };

const config = (allowPrivate = false) =>
  ({ get: () => allowPrivate }) as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;

const dns = fakeDns({
  'api.example.com': ['93.184.216.34'],
  'dual.example.com': ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'],
  'rebind.example.com': ['93.184.216.34', '10.0.0.5'], // one private answer is enough to refuse
  'metadata.example.com': ['169.254.169.254'],
  'v6local.example.com': ['fd00::1'],
  'mapped.example.com': ['::ffff:127.0.0.1'],
});

describe('UrlSafetyService (SSRF guard)', () => {
  const svc = new UrlSafetyService(dns, config());

  it('accepts a public https URL and returns the vetted addresses', async () => {
    const t = await svc.assertSafe('  https://api.example.com/health#frag ');
    expect(t.url.toString()).toBe('https://api.example.com/health');
    expect(t.addresses).toEqual(['93.184.216.34']);
  });

  it('accepts public IPv6 answers', async () => {
    await expect(
      svc.assertSafe('http://dual.example.com'),
    ).resolves.toBeTruthy();
  });

  it.each([
    ['ftp://api.example.com/file', /http and https/],
    ['file:///etc/passwd', /http and https/],
    ['gopher://api.example.com', /http and https/],
    ['javascript:alert(1)', /http and https/],
    ['not a url', /full URL/],
    ['https://user:pass@api.example.com', /user name and password/],
  ])('rejects %s', async (url, message) => {
    await expect(svc.assertSafe(url)).rejects.toThrow(message);
  });

  it.each([
    'http://localhost:3000',
    'http://LOCALHOST',
    'http://app.localhost',
    'http://printer.local',
    'http://db.internal',
    'http://router.home.arpa',
  ])('rejects internal host name %s without resolving it', async (url) => {
    await expect(svc.assertSafe(url)).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it.each([
    ['loopback', 'http://127.0.0.1'],
    ['loopback (other)', 'http://127.1.2.3:8080'],
    ['decimal-encoded loopback', 'http://2130706433/'],
    ['hex-encoded loopback', 'http://0x7f.1/'],
    ['zero address', 'http://0.0.0.0'],
    ['private 10/8', 'http://10.1.2.3'],
    ['private 172.16/12', 'http://172.20.0.1'],
    ['private 192.168/16', 'http://192.168.1.1'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['carrier-grade NAT', 'http://100.64.0.1'],
    ['multicast', 'http://224.0.0.1'],
    ['broadcast', 'http://255.255.255.255'],
    ['IPv6 loopback', 'http://[::1]/'],
    ['IPv6 unique-local', 'http://[fd12::1]/'],
    ['IPv6 link-local', 'http://[fe80::1]/'],
    ['IPv4-mapped IPv6 loopback', 'http://[::ffff:127.0.0.1]/'],
  ])('rejects %s literal (%s)', async (_label, url) => {
    await expect(svc.assertSafe(url)).rejects.toThrow(/private or internal/);
  });

  it.each([
    ['resolves to metadata IP', 'http://metadata.example.com'],
    ['one of several answers is private', 'http://rebind.example.com'],
    ['resolves to IPv6 unique-local', 'http://v6local.example.com'],
    ['resolves to IPv4-mapped loopback', 'http://mapped.example.com'],
  ])('rejects a public-looking name that %s', async (_label, url) => {
    await expect(svc.assertSafe(url)).rejects.toThrow(/private or internal/);
  });

  it('rejects a host name that does not resolve', async () => {
    await expect(
      svc.assertSafe('https://no-such-host.example.org'),
    ).rejects.toThrow(/could not be resolved/);
  });

  it('allows private targets only when MONITOR_ALLOW_PRIVATE_TARGETS is on', async () => {
    const permissive = new UrlSafetyService(dns, config(true));
    await expect(
      permissive.assertSafe('http://127.0.0.1:4000/health'),
    ).resolves.toBeTruthy();
    // ...but never other protocols or embedded credentials
    await expect(permissive.assertSafe('file:///etc/passwd')).rejects.toThrow(
      /http and https/,
    );
  });

  it('treats non-IP strings as blocked addresses', () => {
    expect(svc.isBlocked('not-an-ip')).toBe(true);
    expect(svc.isBlocked('8.8.8.8')).toBe(false);
  });
});
