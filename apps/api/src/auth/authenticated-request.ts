import type { Request } from 'express';
import type { PublicUser } from './public-user.js';
import { SESSION_COOKIE } from './session.js';

export type AuthenticatedRequest = Request & { user?: PublicUser };

/** cookie-parser turns "j:..." values into objects, so check the type. */
export function readSessionToken(request: Request): string | undefined {
  const value: unknown = request.cookies?.[SESSION_COOKIE];
  return typeof value === 'string' && value ? value : undefined;
}
