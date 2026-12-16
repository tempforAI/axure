import type { OAuthProvider } from '@prototyle/api';
import type { Config } from '../config';
import { alipayProvider } from './alipay';
import { appleProvider } from './apple';
import { facebookProvider } from './facebook';
import { githubProvider } from './github';
import { googleProvider } from './google';
import { microsoftProvider } from './microsoft';
import type { Fetch, OAuthProviderImpl } from './types';
import { wechatProvider } from './wechat';

export * from './types';

/** Build the configured providers (only those whose keys are present). */
export function buildProviders(config: Config, fetchImpl: Fetch, now?: () => Date): Partial<Record<OAuthProvider, OAuthProviderImpl>> {
  const o = config.oauth;
  const out: Partial<Record<OAuthProvider, OAuthProviderImpl>> = {};
  if (o.google) out.google = googleProvider(o.google, fetchImpl);
  if (o.apple) out.apple = appleProvider(o.apple, fetchImpl);
  if (o.wechat) out.wechat = wechatProvider(o.wechat, fetchImpl);
  if (o.alipay) out.alipay = alipayProvider(o.alipay, fetchImpl, now);
  if (o.facebook) out.facebook = facebookProvider(o.facebook, fetchImpl);
  if (o.github) out.github = githubProvider(o.github, fetchImpl);
  if (o.microsoft) out.microsoft = microsoftProvider(o.microsoft, fetchImpl);
  return out;
}
