import { formBody, OAuthError, readJson, requireParam, type Fetch, type OAuthProviderImpl } from './types';

/** GitHub OAuth app; the primary verified email comes from /user/emails. */
export function githubProvider(cfg: { clientId: string; clientSecret: string }, fetchImpl: Fetch): OAuthProviderImpl {
  return {
    id: 'github',
    pkce: true,
    nonce: false,
    authorizeUrl({ state, redirectUri, codeChallenge }) {
      return `https://github.com/login/oauth/authorize?${new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: redirectUri,
        scope: 'read:user user:email',
        state,
        allow_signup: 'true',
        code_challenge: codeChallenge!,
        code_challenge_method: 'S256',
      })}`;
    },
    async callback({ params, redirectUri, codeVerifier }) {
      const code = requireParam(params, 'code');
      const tok = await readJson<{ access_token?: string; error?: string; error_description?: string }>(
        await fetchImpl('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
          body: formBody({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: redirectUri, code_verifier: codeVerifier }),
        }),
        'GitHub token exchange',
      );
      if (!tok.access_token) throw new OAuthError('provider_error', tok.error_description ?? 'GitHub did not return an access token.');
      const headers = { authorization: `Bearer ${tok.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'Prototyle', 'x-github-api-version': '2022-11-28' };
      const user = await readJson<{ id: number; login: string; name: string | null; avatar_url: string | null }>(await fetchImpl('https://api.github.com/user', { headers }), 'GitHub user');
      const emails = await readJson<Array<{ email: string; primary: boolean; verified: boolean }>>(await fetchImpl('https://api.github.com/user/emails', { headers }), 'GitHub emails').catch(
        () => [] as Array<{ email: string; primary: boolean; verified: boolean }>,
      );
      const primary = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
      return {
        provider: 'github',
        providerUserId: String(user.id),
        email: primary?.email ?? null,
        emailVerified: !!primary,
        name: user.name || user.login,
        avatarUrl: user.avatar_url,
        data: { login: user.login },
      };
    },
  };
}
