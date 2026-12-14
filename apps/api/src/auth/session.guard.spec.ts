import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { hashSessionToken } from './session.js';
import { SessionGuard } from './session.guard.js';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Ada',
  surname: 'Nowak',
  email: 'ada@example.com',
  emailVerified: true,
  role: 'DEVELOPER',
  passwordHash: 'secret-hash',
};

function setup(cookie?: unknown) {
  const findUnique = vi.fn();
  const prisma = { session: { findUnique } } as unknown as PrismaService;
  const request: { cookies: object; user?: object } = {
    cookies: { wm_session: cookie },
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const guard = new SessionGuard(new AuthService(prisma));
  return { findUnique, request, run: () => guard.canActivate(context) };
}

describe('SessionGuard', () => {
  it.each([
    ['is missing', undefined],
    ['is empty', ''],
    ['was parsed as JSON', { a: 1 }],
  ])('rejects a cookie that %s without querying', async (_name, cookie) => {
    const { findUnique, run } = setup(cookie);

    await expect(run()).rejects.toThrow(UnauthorizedException);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects an unknown token', async () => {
    const { findUnique, run } = setup('unknown');
    findUnique.mockResolvedValue(null);

    await expect(run()).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an expired session', async () => {
    const { findUnique, run } = setup('token');
    findUnique.mockResolvedValue({ expiresAt: new Date(Date.now() - 1), user });

    await expect(run()).rejects.toThrow(UnauthorizedException);
  });

  it('attaches the public user for a valid session', async () => {
    const { findUnique, request, run } = setup('token');
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      user,
    });

    await expect(run()).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashSessionToken('token') },
      include: { user: true },
    });
    const {
      emailVerified: _verified,
      passwordHash: _hash,
      ...publicUser
    } = user;
    expect(request.user).toStrictEqual(publicUser);
  });
});
