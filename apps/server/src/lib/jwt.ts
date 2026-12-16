import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { Config } from '../config';

const ISSUER = 'prototyle';

export interface AccessClaims {
  userId: string;
  sessionId: string;
}

export async function signAccessToken(config: Config, claims: AccessClaims, now = new Date()): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sid: claims.sessionId, typ: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience('prototyle:api')
    .setIssuedAt(iat)
    .setExpirationTime(iat + config.accessTokenTtl)
    .sign(config.jwtSecret);
}

export async function verifyAccessToken(config: Config, token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, config.jwtSecret, { issuer: ISSUER, audience: 'prototyle:api', algorithms: ['HS256'] });
    if (payload.typ !== 'access' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { userId: payload.sub, sessionId: payload.sid };
  } catch {
    return null;
  }
}

/** Generic short-lived signed token for a purpose (share unlock, invoice links...). */
export async function signPurposeToken(config: Config, purpose: string, data: Record<string, unknown>, ttlSeconds: number): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...data, typ: purpose })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(`prototyle:${purpose}`)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ttlSeconds)
    .sign(config.jwtSecret);
}

export async function verifyPurposeToken<T extends JWTPayload>(config: Config, purpose: string, token: string): Promise<T | null> {
  try {
    const { payload } = await jwtVerify(token, config.jwtSecret, { issuer: ISSUER, audience: `prototyle:${purpose}`, algorithms: ['HS256'] });
    return payload.typ === purpose ? (payload as T) : null;
  } catch {
    return null;
  }
}
