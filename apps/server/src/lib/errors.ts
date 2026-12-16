import type { ApiErrorBody } from '@prototyle/api';

/** An error that maps to an HTTP response `{ error: { code, message, details? } }`. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...(this.details === undefined ? {} : { details: this.details }) } };
  }
}

export const badRequest = (message: string, code = 'bad_request', details?: unknown) => new HttpError(400, code, message, details);
export const unauthorized = (message = 'Sign in to continue.', code = 'unauthorized') => new HttpError(401, code, message);
export const forbidden = (message = 'You do not have permission to do this.', code = 'forbidden', details?: unknown) => new HttpError(403, code, message, details);
export const notFound = (what = 'Resource', code = 'not_found') => new HttpError(404, code, `${what} not found.`);
export const conflict = (message: string, code = 'conflict', details?: unknown) => new HttpError(409, code, message, details);
export const planLimit = (message: string, details?: unknown) => new HttpError(402, 'plan_limit', message, details);
export const planFeature = (feature: string) => new HttpError(402, 'plan_limit', `Your plan does not include ${feature}. Upgrade to use it.`, { feature });
export const notConfigured = (what: string) => new HttpError(501, 'not_configured', `${what} is not configured on this server.`);
