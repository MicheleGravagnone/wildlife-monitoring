import type { ExecutionContext } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { OptionalSessionGuard } from './optional-session.guard.js';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Ada',
  surname: 'Nowak',
  email: 'ada@example.com',
  role: 'DEVELOPER',
};

function setup(cookie?: unknown, session: object | null = null) {
  const findUnique = vi.fn().mockResolvedValue(session);
  const prisma = { session: { findUnique } } as unknown as PrismaService;
  const request: { cookies: object; user?: object } = {
    cookies: { wm_session: cookie },
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const guard = new OptionalSessionGuard(new AuthService(prisma));
  return { request, run: () => guard.canActivate(context) };
}

const expiring = (offsetMs: number) => ({
  expiresAt: new Date(Date.now() + offsetMs),
  user: { ...user, emailVerified: true, passwordHash: 'secret-hash' },
});

describe('OptionalSessionGuard', () => {
  it.each([
    ['a missing cookie', undefined, null],
    ['a cookie parsed as JSON', {}, null],
    ['an unknown token', 'unknown', null],
    ['an expired session', 'token', expiring(-1)],
  ])('lets %s through as a visitor', async (_name, cookie, session) => {
    const { request, run } = setup(cookie, session);

    await expect(run()).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('attaches the public user for a valid session', async () => {
    const { request, run } = setup('token', expiring(60_000));

    await expect(run()).resolves.toBe(true);
    expect(request.user).toStrictEqual(user);
  });
});
