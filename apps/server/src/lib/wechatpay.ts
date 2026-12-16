import { createDecipheriv, createPublicKey, createSign, createVerify, randomBytes, X509Certificate, type KeyObject } from 'node:crypto';
import { loadPrivateKey } from './alipay';

/**
 * WeChat Pay API v3 client: request signing (WECHATPAY2-SHA256-RSA2048), response and callback
 * signature verification with the platform certificate (or WeChat Pay public key), and
 * AEAD_AES_256_GCM decryption of callback resources with the API v3 key.
 */

export interface WechatPayConfig {
  mchId: string;
  appId: string;
  apiV3Key: string;
  serialNo: string;
  privateKey: string;
  /** Platform certificate PEM, or the WeChat Pay public key PEM. */
  platformCert: string;
  platformCertSerial?: string;
  baseUrl: string;
}

export interface WechatResource {
  algorithm: string;
  ciphertext: string;
  associated_data?: string;
  nonce: string;
  original_type?: string;
}

export interface WechatNotification {
  id: string;
  create_time: string;
  event_type: string;
  resource_type: string;
  resource: WechatResource;
  summary?: string;
}

export interface WechatTransaction {
  appid: string;
  mchid: string;
  out_trade_no: string;
  transaction_id?: string;
  trade_state: 'SUCCESS' | 'REFUND' | 'NOTPAY' | 'CLOSED' | 'REVOKED' | 'USERPAYING' | 'PAYERROR';
  amount?: { total: number; payer_total?: number; currency: string };
  success_time?: string;
}

export class WechatPayError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'WechatPayError';
  }
}

export function platformPublicKey(pem: string): KeyObject {
  const p = pem.trim();
  if (p.includes('BEGIN CERTIFICATE')) return new X509Certificate(p).publicKey;
  return createPublicKey(p);
}

/** Message format shared by requests: METHOD\nURL\nTIMESTAMP\nNONCE\nBODY\n */
export function requestMessage(method: string, pathWithQuery: string, timestamp: string, nonce: string, body: string): string {
  return `${method}\n${pathWithQuery}\n${timestamp}\n${nonce}\n${body}\n`;
}

export function signMessage(message: string, privateKey: KeyObject): string {
  return createSign('RSA-SHA256').update(message, 'utf8').sign(privateKey, 'base64');
}

/** Verify a response or callback: TIMESTAMP\nNONCE\nBODY\n signed by the platform key. */
export function verifySignature(timestamp: string, nonce: string, body: string, signature: string, publicKey: KeyObject): boolean {
  try {
    return createVerify('RSA-SHA256').update(`${timestamp}\n${nonce}\n${body}\n`, 'utf8').verify(publicKey, signature, 'base64');
  } catch {
    return false;
  }
}

/** Decrypt a callback resource. The last 16 bytes of the ciphertext are the GCM tag. */
export function decryptResource(resource: WechatResource, apiV3Key: string): string {
  if (resource.algorithm !== 'AEAD_AES_256_GCM') throw new Error(`unsupported algorithm ${resource.algorithm}`);
  const key = Buffer.from(apiV3Key, 'utf8');
  if (key.length !== 32) throw new Error('API v3 key must be 32 bytes');
  const data = Buffer.from(resource.ciphertext, 'base64');
  const tag = data.subarray(data.length - 16);
  const ct = data.subarray(0, data.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(resource.nonce, 'utf8'));
  decipher.setAuthTag(tag);
  if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data, 'utf8'));
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export class WechatPayClient {
  private priv: KeyObject;
  private platform: KeyObject;

  constructor(
    private cfg: WechatPayConfig,
    private fetchImpl: typeof fetch,
    private now: () => Date = () => new Date(),
  ) {
    this.priv = loadPrivateKey(cfg.privateKey);
    this.platform = platformPublicKey(cfg.platformCert);
  }

  get appId(): string {
    return this.cfg.appId;
  }
  get mchId(): string {
    return this.cfg.mchId;
  }

  authorization(method: string, pathWithQuery: string, body: string, timestamp = String(Math.floor(this.now().getTime() / 1000)), nonce = randomBytes(16).toString('hex')): string {
    const signature = signMessage(requestMessage(method, pathWithQuery, timestamp, nonce, body), this.priv);
    return `WECHATPAY2-SHA256-RSA2048 mchid="${this.cfg.mchId}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${this.cfg.serialNo}"`;
  }

  async request<T>(method: 'GET' | 'POST', pathWithQuery: string, payload?: unknown): Promise<T> {
    const body = payload === undefined ? '' : JSON.stringify(payload);
    const headers: Record<string, string> = {
      accept: 'application/json',
      'user-agent': 'Prototyle-Server',
      authorization: this.authorization(method, pathWithQuery, body),
    };
    if (body) headers['content-type'] = 'application/json';
    if (this.cfg.platformCertSerial) headers['wechatpay-serial'] = this.cfg.platformCertSerial;
    const res = await this.fetchImpl(`${this.cfg.baseUrl}${pathWithQuery}`, { method, headers, body: body || undefined });
    const text = await res.text();
    if (res.status !== 204 && !this.verifyHeaders(res.headers, text)) throw new WechatPayError(res.status, 'invalid_signature', 'WeChat Pay response signature is invalid.');
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) throw new WechatPayError(res.status, String(data.code ?? 'error'), String(data.message ?? `WeChat Pay request failed (${res.status})`));
    return data as T;
  }

  private verifyHeaders(h: Headers, body: string): boolean {
    const ts = h.get('wechatpay-timestamp');
    const nonce = h.get('wechatpay-nonce');
    const sig = h.get('wechatpay-signature');
    if (!ts || !nonce || !sig) return false;
    return verifySignature(ts, nonce, body, sig, this.platform);
  }

  /** Verify an incoming callback (raw body + headers) and return the decrypted transaction. */
  parseNotification(headers: Record<string, string | string[] | undefined>, rawBody: string, maxSkewSeconds = 300): { notification: WechatNotification; transaction: WechatTransaction } {
    const h = (k: string) => {
      const v = headers[k];
      return Array.isArray(v) ? v[0] : v;
    };
    const ts = h('wechatpay-timestamp');
    const nonce = h('wechatpay-nonce');
    const sig = h('wechatpay-signature');
    const serial = h('wechatpay-serial');
    if (!ts || !nonce || !sig) throw new WechatPayError(401, 'missing_signature', 'Missing WeChat Pay signature headers.');
    if (Math.abs(Math.floor(this.now().getTime() / 1000) - Number(ts)) > maxSkewSeconds) throw new WechatPayError(401, 'stale', 'WeChat Pay notification timestamp is too old.');
    if (this.cfg.platformCertSerial && serial && serial !== this.cfg.platformCertSerial) throw new WechatPayError(401, 'unknown_serial', `Unknown platform certificate serial ${serial}.`);
    if (!verifySignature(ts, nonce, rawBody, sig, this.platform)) throw new WechatPayError(401, 'invalid_signature', 'WeChat Pay notification signature is invalid.');
    const notification = JSON.parse(rawBody) as WechatNotification;
    const transaction = JSON.parse(decryptResource(notification.resource, this.cfg.apiV3Key)) as WechatTransaction;
    return { notification, transaction };
  }

  async native(p: { outTradeNo: string; description: string; amount: number; notifyUrl: string; expiresAt: Date; attach?: string }): Promise<{ code_url: string }> {
    return this.request('POST', '/v3/pay/transactions/native', {
      appid: this.cfg.appId,
      mchid: this.cfg.mchId,
      description: p.description.slice(0, 127),
      out_trade_no: p.outTradeNo,
      time_expire: rfc3339Beijing(p.expiresAt),
      attach: p.attach,
      notify_url: p.notifyUrl,
      amount: { total: p.amount, currency: 'CNY' },
    });
  }

  async h5(p: { outTradeNo: string; description: string; amount: number; notifyUrl: string; expiresAt: Date; clientIp: string; attach?: string }): Promise<{ h5_url: string }> {
    return this.request('POST', '/v3/pay/transactions/h5', {
      appid: this.cfg.appId,
      mchid: this.cfg.mchId,
      description: p.description.slice(0, 127),
      out_trade_no: p.outTradeNo,
      time_expire: rfc3339Beijing(p.expiresAt),
      attach: p.attach,
      notify_url: p.notifyUrl,
      amount: { total: p.amount, currency: 'CNY' },
      scene_info: { payer_client_ip: p.clientIp, h5_info: { type: 'Wap', app_name: 'Prototyle' } },
    });
  }

  async query(outTradeNo: string): Promise<WechatTransaction> {
    return this.request('GET', `/v3/pay/transactions/out-trade-no/${encodeURIComponent(outTradeNo)}?mchid=${encodeURIComponent(this.cfg.mchId)}`);
  }

  async close(outTradeNo: string): Promise<void> {
    await this.request('POST', `/v3/pay/transactions/out-trade-no/${encodeURIComponent(outTradeNo)}/close`, { mchid: this.cfg.mchId });
  }
}

/** WeChat Pay expects RFC 3339 with the +08:00 offset. */
export function rfc3339Beijing(d: Date): string {
  const t = new Date(d.getTime() + 8 * 3_600_000);
  return `${t.toISOString().slice(0, 19)}+08:00`;
}
