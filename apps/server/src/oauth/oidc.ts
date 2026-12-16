import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';
import { OAuthError, readJson, type Fetch } from './types';

export interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

const discoveryCache = new Map<string, { at: number; doc: OidcDiscovery }>();
const jwksCache = new Map<string, { at: number; jwks: JSONWebKeySet }>();
const TTL = 3_600_000;

export async function discover(fetchImpl: Fetch, issuer: string): Promise<OidcDiscovery> {
  const key = issuer.replace(/\/$/, '');
  const hit = discoveryCache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.doc;
  const doc = await readJson<OidcDiscovery>(await fetchImpl(`${key}/.well-known/openid-configuration`, { headers: { accept: 'application/json' } }), 'OIDC discovery');
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) throw new OAuthError('provider_error', 'OIDC discovery document is incomplete.');
  discoveryCache.set(key, { at: Date.now(), doc });
  return doc;
}

async function jwks(fetchImpl: Fetch, uri: string, force = false): Promise<JSONWebKeySet> {
  const hit = jwksCache.get(uri);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.jwks;
  const set = await readJson<JSONWebKeySet>(await fetchImpl(uri, { headers: { accept: 'application/json' } }), 'JWKS');
  jwksCache.set(uri, { at: Date.now(), jwks: set });
  return set;
}

/** Verify an id_token's signature (keys fetched through the injected fetch), audience, expiry and nonce. */
export async function verifyIdToken(
  fetchImpl: Fetch,
  token: string,
  opts: { jwksUri: string; audience: string; issuer?: string | string[] | ((iss: string, payload: JWTPayload) => boolean); nonce?: string },
): Promise<JWTPayload> {
  const attempt = async (force: boolean) => {
    const keys = createLocalJWKSet(await jwks(fetchImpl, opts.jwksUri, force));
    const issuerOpt = typeof opts.issuer === 'function' ? undefined : opts.issuer;
    const { payload } = await jwtVerify(token, keys, { audience: opts.audience, issuer: issuerOpt, clockTolerance: 60 });
    return payload;
  };
  let payload: JWTPayload;
  try {
    payload = await attempt(false);
  } catch (err) {
    const code = (err as { code?: string }).code;
    // Keys rotate: refetch once when the key id is unknown.
    if (code === 'ERR_JWKS_NO_MATCHING_KEY') payload = await attempt(true).catch((e) => fail(e));
    else fail(err);
  }
  if (typeof opts.issuer === 'function' && !opts.issuer(String(payload!.iss ?? ''), payload!)) throw new OAuthError('invalid_token', 'id_token issuer is not trusted.');
  if (opts.nonce !== undefined && payload!.nonce !== opts.nonce) throw new OAuthError('invalid_token', 'id_token nonce mismatch.');
  return payload!;
}

function fail(err: unknown): never {
  throw new OAuthError('invalid_token', `id_token verification failed: ${(err as Error).message}`);
}

export function clearOidcCaches(): void {
  discoveryCache.clear();
  jwksCache.clear();
}

export const emailVerifiedClaim = (v: unknown) => v === true || v === 'true';
