import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions } from 'express';

export const SESSION_COOKIE = 'wm_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const createSessionToken = () => randomBytes(32).toString('base64url');

/** Only this hash is stored, so a leaked database holds no usable cookies. */
export const hashSessionToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** COOKIE_SECURE wins; without it, cookies are Secure in production. */
function isSecureCookie(): boolean {
  const value = process.env.COOKIE_SECURE;
  if (!value) return process.env.NODE_ENV === 'production';
  if (value !== 'true' && value !== 'false') {
    throw new Error('COOKIE_SECURE must be "true" or "false"');
  }
  return value === 'true';
}

/** Setting and clearing the cookie must use the same attributes. */
export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api',
    secure: isSecureCookie(),
  };
}
