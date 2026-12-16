import { createPrivateKey, createPublicKey, createSign, createVerify, type KeyObject } from 'node:crypto';

/**
 * Alipay OpenAPI (gateway.do) client with RSA2 (SHA256withRSA) signing and response verification.
 * Used by Alipay sign-in (alipay.system.oauth.token, alipay.user.info.share) and payments
 * (alipay.trade.page.pay, alipay.trade.precreate, alipay.trade.query, async notifications).
 */

export interface AlipayConfig {
  appId: string;
  privateKey: string;
  alipayPublicKey: string;
  gateway: string;
}

/** Accepts PEM or the bare base64 keys produced by Alipay's key tool (PKCS#8 or PKCS#1). */
export function loadPrivateKey(key: string): KeyObject {
  const k = key.trim();
  if (k.includes('-----BEGIN')) return createPrivateKey(k);
  const der = Buffer.from(k.replace(/\s+/g, ''), 'base64');
  try {
    return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  } catch {
    return createPrivateKey({ key: der, format: 'der', type: 'pkcs1' });
  }
}

export function loadPublicKey(key: string): KeyObject {
  const k = key.trim();
  if (k.includes('-----BEGIN')) return createPublicKey(k);
  return createPublicKey({ key: Buffer.from(k.replace(/\s+/g, ''), 'base64'), format: 'der', type: 'spki' });
}

/** `k1=v1&k2=v2` over the sorted, non-empty parameters, excluding `exclude`. */
export function signContent(params: Record<string, string | undefined | null>, exclude: string[] = ['sign']): string {
  return Object.keys(params)
    .filter((k) => !exclude.includes(k) && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
}

export function rsa2Sign(content: string, privateKey: KeyObject | string): string {
  const key = typeof privateKey === 'string' ? loadPrivateKey(privateKey) : privateKey;
  return createSign('RSA-SHA256').update(content, 'utf8').sign(key, 'base64');
}

export function rsa2Verify(content: string, signature: string, publicKey: KeyObject | string): boolean {
  try {
    const key = typeof publicKey === 'string' ? loadPublicKey(publicKey) : publicKey;
    return createVerify('RSA-SHA256').update(content, 'utf8').verify(key, signature, 'base64');
  } catch {
    return false;
  }
}

/** Alipay wants Beijing time as `yyyy-MM-dd HH:mm:ss`. */
export function alipayTimestamp(d: Date): string {
  const t = new Date(d.getTime() + 8 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
}

/** Extract the raw JSON text of `key` from a response, exactly as signed by Alipay. */
export function extractSignedJson(raw: string, key: string): string | null {
  const marker = `"${key}"`;
  let i = raw.indexOf(marker);
  if (i < 0) return null;
  i = raw.indexOf(':', i + marker.length);
  if (i < 0) return null;
  i++;
  while (/\s/.test(raw[i] ?? '')) i++;
  const start = i;
  if (raw[i] !== '{') return null;
  let depth = 0;
  let inStr = false;
  for (; i < raw.length; i++) {
    const c = raw[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return raw.slice(start, i + 1);
  }
  return null;
}

export class AlipayError extends Error {
  constructor(
    public code: string,
    message: string,
    public subCode?: string,
  ) {
    super(message);
    this.name = 'AlipayError';
  }
}

export class AlipayClient {
  private priv: KeyObject;
  private pub: KeyObject;

  constructor(
    private cfg: AlipayConfig,
    private fetchImpl: typeof fetch,
    private now: () => Date = () => new Date(),
  ) {
    this.priv = loadPrivateKey(cfg.privateKey);
    this.pub = loadPublicKey(cfg.alipayPublicKey);
  }

  get appId(): string {
    return this.cfg.appId;
  }

  /** Common + business parameters with `sign` added. */
  signedParams(method: string, extra: Record<string, string | undefined>, bizContent?: Record<string, unknown>): Record<string, string> {
    const params: Record<string, string> = {
      app_id: this.cfg.appId,
      method,
      format: 'JSON',
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: alipayTimestamp(this.now()),
      version: '1.0',
    };
    for (const [k, v] of Object.entries(extra)) if (v !== undefined) params[k] = v;
    if (bizContent) params.biz_content = JSON.stringify(bizContent);
    params.sign = rsa2Sign(signContent(params), this.priv);
    return params;
  }

  /** URL for browser redirects (e.g. alipay.trade.page.pay). */
  pageUrl(method: string, extra: Record<string, string | undefined>, bizContent?: Record<string, unknown>): string {
    const params = this.signedParams(method, extra, bizContent);
    return `${this.cfg.gateway}?${new URLSearchParams(params).toString()}`;
  }

  /** Call an API method and return its verified `<method>_response` object (throws on business errors). */
  async call<T extends Record<string, unknown>>(method: string, extra: Record<string, string | undefined> = {}, bizContent?: Record<string, unknown>): Promise<T> {
    const params = this.signedParams(method, extra, bizContent);
    const res = await this.fetchImpl(`${this.cfg.gateway}?charset=utf-8`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams(params).toString(),
    });
    const raw = await res.text();
    return this.parseResponse<T>(method, raw);
  }

  parseResponse<T extends Record<string, unknown>>(method: string, raw: string): T {
    const key = `${method.replace(/\./g, '_')}_response`;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new AlipayError('invalid_response', 'Alipay returned an invalid response.');
    }
    const usedKey = data[key] ? key : data.error_response ? 'error_response' : null;
    if (!usedKey) throw new AlipayError('invalid_response', 'Alipay response is missing its payload.');
    const body = data[usedKey] as { code?: string; msg?: string; sub_code?: string; sub_msg?: string };
    const sign = data.sign as string | undefined;
    if (sign) {
      const signed = extractSignedJson(raw, usedKey);
      if (!signed || !rsa2Verify(signed, sign, this.pub)) throw new AlipayError('invalid_signature', 'Alipay response signature is invalid.');
    } else if (body.code === '10000') {
      // Successful responses are always signed.
      throw new AlipayError('invalid_signature', 'Alipay response is not signed.');
    }
    if (body.code && body.code !== '10000') throw new AlipayError(body.code, body.sub_msg ?? body.msg ?? 'Alipay request failed.', body.sub_code);
    return body as unknown as T;
  }

  /** Verify an async notification (form params). `sign` and `sign_type` are excluded from the content. */
  verifyNotification(params: Record<string, string>): boolean {
    const sign = params.sign;
    if (!sign) return false;
    if (params.app_id && params.app_id !== this.cfg.appId) return false;
    return rsa2Verify(signContent(params, ['sign', 'sign_type']), sign, this.pub);
  }
}
