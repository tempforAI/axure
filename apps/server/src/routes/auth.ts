import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { OAUTH_PROVIDERS, type OAuthProvider, type ProvidersResponse } from '@prototyle/api';
import { z } from 'zod';
import { enabledOAuthProviders } from '../config';
import { pkcePair, randomToken } from '../lib/crypto';
import { HttpError, notConfigured } from '../lib/errors';
import { verifyAccessToken } from '../lib/jwt';
import { OAuthError } from '../oauth';
import { BINDING_COOKIE } from '../services/redirects';
import { email, meta, parse, userId, type RouteDeps } from './helpers';

const AUTH_LIMIT = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export async function authRoutes(app: FastifyInstance, { svc }: RouteDeps) {
  const { config } = svc.ctx;
  const secureCookies = config.publicApiUrl.startsWith('https://');

  const setBinding = (reply: FastifyReply, value: string) =>
    reply.setCookie(BINDING_COOKIE, value, {
      path: '/api/v1/',
      httpOnly: true,
      secure: secureCookies,
      // Apple and SAML post back cross-site, which needs SameSite=None (and https).
      sameSite: secureCookies ? 'none' : 'lax',
      maxAge: 15 * 60,
    });

  // ---------------------------------------------------------------- email + password

  app.get('/auth/providers', async (): Promise<ProvidersResponse> => ({ oauth: enabledOAuthProviders(config), emailPassword: config.passwordLogin }));

  app.post('/auth/register', { config: AUTH_LIMIT }, async (req) => {
    const body = parse(
      z.object({ email, password: z.string().max(256), name: z.string().trim().min(1).max(100), locale: z.string().max(20).optional(), inviteToken: z.string().max(200).optional() }),
      req.body,
    );
    return svc.auth.register(body, meta(req));
  });

  app.post('/auth/login', { config: AUTH_LIMIT }, async (req) => {
    const body = parse(z.object({ email, password: z.string().max(256) }), req.body);
    return svc.auth.login(body.email, body.password, meta(req));
  });

  app.post('/auth/refresh', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ refreshToken: z.string().min(10).max(300) }), req.body);
    return svc.auth.refresh(body.refreshToken, meta(req));
  });

  app.post('/auth/logout', async (req, reply) => {
    const body = parse(z.object({ refreshToken: z.string().max(300).optional() }), req.body);
    await svc.auth.logout(body.refreshToken, req.auth);
    return reply.status(204).send();
  });

  app.post('/auth/exchange', { config: AUTH_LIMIT }, async (req) => {
    const body = parse(z.object({ code: z.string().min(10).max(200) }), req.body);
    return svc.auth.exchangeCode(body.code, meta(req));
  });

  // A signed-in web session mints a one-time code that the desktop app exchanges (prototyle://auth/callback).
  app.post('/auth/handoff', { config: AUTH_LIMIT }, async (req) => {
    const uid = userId(req);
    const code = await svc.auth.issueCode(uid, 'desktop');
    return { code, redirect: `prototyle://auth/callback?code=${encodeURIComponent(code)}` };
  });

  app.post('/auth/verify-email', { config: AUTH_LIMIT }, async (req) => {
    const body = parse(z.object({ token: z.string().min(10).max(200) }), req.body);
    await svc.auth.verifyEmail(body.token);
    return { ok: true as const };
  });

  app.post('/auth/resend-verification', { config: { rateLimit: { max: 3, timeWindow: '10 minutes' } } }, async (req) => {
    await svc.auth.sendVerification(userId(req));
    return { ok: true as const };
  });

  app.post('/auth/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req) => {
    const body = parse(z.object({ email }), req.body);
    await svc.auth.forgotPassword(body.email);
    return { ok: true as const };
  });

  app.post('/auth/reset-password', { config: AUTH_LIMIT }, async (req) => {
    const body = parse(z.object({ token: z.string().min(10).max(200), password: z.string().max(256) }), req.body);
    await svc.auth.resetPassword(body.token, body.password, meta(req));
    return { ok: true as const };
  });

  // ---------------------------------------------------------------- OAuth

  const redirectUri = (provider: string) => `${config.publicApiUrl}/api/v1/auth/oauth/${provider}/callback`;

  const fail = (reply: FastifyReply, redirect: string | null, code: string, message: string) => {
    const target = redirect && svc.redirects.isAllowedRedirect(redirect) ? redirect : `${config.publicAppUrl}/`;
    return reply.redirect(svc.redirects.withParams(target, { error: code, error_description: message.slice(0, 300) }), 302);
  };

  app.get('/auth/oauth/:provider/start', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { provider } = parse(z.object({ provider: z.enum(OAUTH_PROVIDERS as [OAuthProvider, ...OAuthProvider[]]) }), req.params);
    const q = parse(z.object({ redirect: z.string().max(2000), link: z.string().max(4000).optional() }), req.query);
    const impl = svc.oauth[provider];
    if (!impl) throw notConfigured(`Sign-in with ${provider}`);
    if (!svc.redirects.isAllowedRedirect(q.redirect)) throw new HttpError(400, 'invalid_redirect', 'This redirect address is not allowed.');
    let linkUserId: string | null = null;
    if (q.link) {
      const claims = await verifyAccessToken(config, q.link);
      if (!claims) throw new HttpError(401, 'unauthorized', 'Sign in again to link an account.');
      linkUserId = claims.userId;
    }
    const pkce = impl.pkce ? pkcePair() : null;
    const nonce = impl.nonce ? randomToken(16) : undefined;
    const { state, binding } = await svc.redirects.create('oauth', provider, { redirect: q.redirect, linkUserId, verifier: pkce?.verifier ?? null, nonce: nonce ?? null }, req.cookies[BINDING_COOKIE]);
    setBinding(reply, binding);
    const url = await impl.authorizeUrl({ state, redirectUri: redirectUri(provider), codeChallenge: pkce?.challenge, nonce });
    return reply.redirect(url, 302);
  });

  const oauthCallback = async (req: FastifyRequest, reply: FastifyReply) => {
    const provider = (req.params as { provider?: string }).provider as OAuthProvider;
    const params = { ...((req.query as Record<string, string>) ?? {}), ...((req.method === 'POST' ? (req.body as Record<string, string>) : null) ?? {}) };
    const stored = await svc.redirects.consume<{ redirect: string; linkUserId: string | null; verifier: string | null; nonce: string | null }>('oauth', params.state, req.cookies[BINDING_COOKIE]);
    if (!stored || stored.provider !== provider) return fail(reply, null, 'invalid_state', 'The sign-in session expired or was started in another browser. Try again.');
    const { redirect, linkUserId, verifier, nonce } = stored.data;
    const impl = svc.oauth[provider];
    if (!impl) return fail(reply, redirect, 'not_configured', `${provider} sign-in is not configured.`);
    try {
      const profile = await impl.callback({ params, redirectUri: redirectUri(provider), codeVerifier: verifier ?? undefined, nonce: nonce ?? undefined });
      if (!linkUserId && profile.email) {
        const sso = await svc.sso.lookupByEmail(profile.email);
        if (sso?.enforce) return fail(reply, redirect, 'sso_required', 'Your organisation requires single sign-on.');
      }
      const { user, created } = await svc.auth.resolveExternal(profile, { linkUserId });
      if (linkUserId) await svc.audit.logForUser(user.id, 'auth.provider_link', { provider }, meta(req));
      else if (created) await svc.audit.logForUser(user.id, 'auth.register', { method: provider }, meta(req));
      const code = await svc.auth.issueCode(user.id, provider);
      return reply.redirect(svc.redirects.withParams(redirect, linkUserId ? { code, linked: provider } : { code }), 302);
    } catch (err) {
      if (err instanceof OAuthError) return fail(reply, redirect, err.code, err.message);
      if (err instanceof HttpError) return fail(reply, redirect, err.code, err.message);
      req.log.error({ err, provider }, 'OAuth callback failed');
      return fail(reply, redirect, 'server_error', 'Sign-in failed. Try again.');
    }
  };
  app.get('/auth/oauth/:provider/callback', oauthCallback);
  app.post('/auth/oauth/:provider/callback', oauthCallback);

  // ---------------------------------------------------------------- enterprise SSO

  app.get('/auth/sso/lookup', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const q = parse(z.object({ email }), req.query);
    const hit = await svc.sso.lookupByEmail(q.email);
    return hit ? { sso: true, workspaceSlug: hit.workspaceSlug } : { sso: false };
  });

  app.get('/auth/sso/start', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = parse(z.object({ q: z.string().trim().min(1).max(254), redirect: z.string().max(2000) }), req.query);
    if (!svc.redirects.isAllowedRedirect(q.redirect)) throw new HttpError(400, 'invalid_redirect', 'This redirect address is not allowed.');
    const hit = await svc.sso.resolve(q.q);
    if (!hit) return fail(reply, q.redirect, 'sso_not_found', 'No single sign-on is set up for this email or workspace.');
    const { row, loginHint } = hit;
    if (row.type === 'oidc') {
      const { verifier, challenge, nonce } = svc.sso.newPkce();
      const { state, binding } = await svc.redirects.create('sso', 'oidc', { workspaceId: row.workspace_id, redirect: q.redirect, verifier, nonce }, req.cookies[BINDING_COOKIE]);
      setBinding(reply, binding);
      return reply.redirect(await svc.sso.oidcAuthorizeUrl(row, state, challenge, nonce, loginHint), 302);
    }
    const { state, binding } = await svc.redirects.create('sso', 'saml', { workspaceId: row.workspace_id, redirect: q.redirect }, req.cookies[BINDING_COOKIE]);
    setBinding(reply, binding);
    const url = await svc.sso.saml(row).getAuthorizeUrlAsync(state, undefined, {});
    return reply.redirect(url, 302);
  });

  const finishSso = async (req: FastifyRequest, reply: FastifyReply, workspaceId: string, redirect: string, run: () => Promise<{ subject: string; email: string; name: string | null }>) => {
    try {
      const profile = await run();
      const uid = await svc.sso.provision(workspaceId, profile, meta(req));
      const code = await svc.auth.issueCode(uid, 'sso');
      return reply.redirect(svc.redirects.withParams(redirect, { code }), 302);
    } catch (err) {
      if (err instanceof OAuthError || err instanceof HttpError) return fail(reply, redirect, err.code, err.message);
      req.log.warn({ err }, 'SSO sign-in failed');
      return fail(reply, redirect, 'sso_failed', (err as Error).message || 'Single sign-on failed.');
    }
  };

  app.get('/auth/sso/oidc/callback', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const stored = await svc.redirects.consume<{ workspaceId: string; redirect: string; verifier: string; nonce: string }>('sso', q.state, req.cookies[BINDING_COOKIE]);
    if (!stored || stored.provider !== 'oidc') return fail(reply, null, 'invalid_state', 'The sign-in session expired. Try again.');
    const { workspaceId, redirect, verifier, nonce } = stored.data;
    if (q.error) return fail(reply, redirect, q.error, q.error_description ?? q.error);
    return finishSso(req, reply, workspaceId, redirect, () => svc.sso.oidcCallback(workspaceId, q.code ?? '', verifier, nonce));
  });

  app.post('/auth/sso/saml/:workspaceId/acs', async (req, reply) => {
    const { workspaceId } = req.params as { workspaceId: string };
    const body = (req.body ?? {}) as Record<string, string>;
    const stored = await svc.redirects.consume<{ workspaceId: string; redirect: string }>('sso', body.RelayState, req.cookies[BINDING_COOKIE]);
    if (!stored || stored.provider !== 'saml' || stored.data.workspaceId !== workspaceId) return fail(reply, null, 'invalid_state', 'Start single sign-on from Prototyle.');
    return finishSso(req, reply, workspaceId, stored.data.redirect, () => svc.sso.samlProfile(workspaceId, body));
  });

  app.get('/auth/sso/saml/:workspaceId/metadata', async (req, reply) => {
    const { workspaceId } = req.params as { workspaceId: string };
    const xml = await svc.sso.samlMetadata(workspaceId);
    return reply.type('application/samlmetadata+xml; charset=utf-8').send(xml);
  });
}
