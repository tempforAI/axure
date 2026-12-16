import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * SSRF protection for outgoing webhook calls: only https URLs, and the host must not resolve to a
 * private, loopback, link-local or otherwise internal address. The check runs inside the socket's
 * DNS lookup, so the address that is validated is the one the connection uses (no DNS rebinding).
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  blocked.addSubnet(net, prefix, 'ipv6');

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, 'ipv4');
  if (family === 6) {
    const lower = ip.toLowerCase();
    // IPv4-mapped / compatible addresses (::ffff:10.0.0.1) are checked as IPv4.
    const mapped = lower.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blocked.check(mapped[1]!, 'ipv4');
    const hexMapped = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMapped) {
      const n = (parseInt(hexMapped[1]!, 16) << 16) | parseInt(hexMapped[2]!, 16);
      const v4 = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
      return blocked.check(v4, 'ipv4');
    }
    return blocked.check(ip, 'ipv6');
  }
  return true;
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export type Resolver = (host: string) => Promise<string[]>;

export const systemResolver: Resolver = (host) =>
  new Promise((resolve, reject) =>
    dnsLookup(host, { all: true, verbatim: true }, (err, addrs: LookupAddress[]) => (err ? reject(err) : resolve(addrs.map((a) => a.address)))),
  );

/** Validate a webhook URL: scheme, no credentials, and every resolved address public. */
export async function assertSafeUrl(raw: string, opts: { resolver?: Resolver; allowHttp?: boolean } = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('Invalid URL.');
  }
  if (url.protocol !== 'https:' && !(opts.allowHttp && url.protocol === 'http:')) throw new UnsafeUrlError('Webhook URLs must use https.');
  if (url.username || url.password) throw new UnsafeUrlError('Webhook URLs must not contain credentials.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new UnsafeUrlError('Webhook URL points to an internal host.');
  const addrs = isIP(host) ? [host] : await (opts.resolver ?? systemResolver)(host).catch(() => {
    throw new UnsafeUrlError(`Could not resolve ${host}.`);
  });
  if (!addrs.length) throw new UnsafeUrlError(`Could not resolve ${host}.`);
  for (const a of addrs) if (isPrivateAddress(a)) throw new UnsafeUrlError('Webhook URL resolves to a private or internal address.');
  return url;
}

/** DNS lookup used by outgoing sockets that refuses private addresses. */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true, verbatim: true }, (err, addrs: LookupAddress[]) => {
    if (err) return (callback as (e: Error | null, a: string, f: number) => void)(err, '', 4);
    const bad = addrs.find((a) => isPrivateAddress(a.address));
    if (bad || !addrs.length) return (callback as (e: Error | null, a: string, f: number) => void)(new UnsafeUrlError('Webhook URL resolves to a private or internal address.'), '', 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addrs);
    const first = addrs[0]!;
    (callback as (e: null, a: string, f: number) => void)(null, first.address, first.family);
  });
};

export interface HttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}
export interface HttpResponse {
  status: number;
  body: string;
}
/** Transport used for connector deliveries (injectable for tests). */
export type HttpTransport = (req: HttpRequest) => Promise<HttpResponse>;

/** Outgoing request with the SSRF-safe lookup, a timeout, no redirects and a capped response size. */
export function createSafeTransport(opts: { allowHttp?: boolean } = {}): HttpTransport {
  return async (req) => {
    const url = await assertSafeUrl(req.url, { allowHttp: opts.allowHttp });
    const isHttps = url.protocol === 'https:';
    const doRequest = isHttps ? httpsRequest : httpRequest;
    return new Promise<HttpResponse>((resolve, reject) => {
      const r = doRequest(
        url,
        {
          method: req.method ?? 'POST',
          headers: { 'user-agent': 'Prototyle-Webhooks/1.0', ...(req.headers ?? {}), ...(req.body !== undefined ? { 'content-length': Buffer.byteLength(req.body).toString() } : {}) },
          lookup: isIP(url.hostname.replace(/^\[|\]$/g, '')) ? undefined : safeLookup,
          timeout: req.timeoutMs ?? 10_000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            size += c.length;
            if (size <= 64 * 1024) chunks.push(c);
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
        },
      );
      r.on('timeout', () => r.destroy(new Error('Request timed out.')));
      r.on('error', reject);
      if (req.body !== undefined) r.write(req.body);
      r.end();
    });
  };
}
