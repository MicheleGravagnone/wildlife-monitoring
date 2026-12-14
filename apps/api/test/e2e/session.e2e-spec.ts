import { PrismaService } from '../../src/prisma/prisma.service.js';
import { useTestApp, TEST_PASSWORD as password } from '../support/test-app.js';

const invalid = {
  statusCode: 401,
  message: 'Invalid email or password',
  error: 'Unauthorized',
};

describe('Session HTTP API', () => {
  const api = useTestApp();
  const me = (cookie?: string) => {
    const request = api.http().get('/api/v1/auth/me');
    return cookie ? request.set('Cookie', cookie) : request;
  };

  it('logs in and sets a locked-down session cookie', async () => {
    const { user, response, setCookie } = await api.createSession();

    expect(response.body).toStrictEqual(user);
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(setCookie).toMatch(/^wm_session=[\w-]{43};/);
    expect(setCookie).toContain('Max-Age=604800');
    expect(setCookie).toContain('Path=/api;');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
  });

  it('stores only a hash of the session token', async () => {
    const { user, cookie } = await api.createSession();

    const [session] = await api
      .get(PrismaService)
      .session.findMany({ where: { userId: user.id } });

    expect(session!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(cookie).not.toContain(session!.tokenHash);
  });

  it('normalizes the email', async () => {
    const user = await api.createUser();

    await api.login(`  ${user.email.toUpperCase()} `).expect(200, user);
  });

  it('returns the current user only with a valid cookie', async () => {
    const { user, cookie } = await api.createSession();

    await me(cookie).expect(200, user);
    await me().expect(401);
    await me('wm_session=unknown').expect(401);
    await me('wm_session=j:{"a":1}').expect(401);
  });

  it('forbids caching the current user', async () => {
    const { cookie } = await api.createSession();

    const response = await me(cookie).expect(200);

    expect(response.headers.vary).toContain('Cookie');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('rejects an expired session', async () => {
    const { user, cookie } = await api.createSession();
    await api.get(PrismaService).session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await me(cookie).expect(401);
  });

  it('revokes the session on logout', async () => {
    const { cookie } = await api.createSession();

    const response = await api
      .http()
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .expect(204);

    expect(response.headers['set-cookie']![0]).toMatch(
      /^wm_session=; Path=\/api; Expires=Thu, 01 Jan 1970/,
    );
    await me(cookie).expect(401);
  });

  it.each([undefined, 'wm_session=unknown'])(
    'logs out with the cookie %s',
    async (cookie) => {
      const request = api.http().post('/api/v1/auth/logout');
      await (cookie ? request.set('Cookie', cookie) : request).expect(204);
    },
  );

  it('answers a wrong password and an unknown email identically', async () => {
    const user = await api.createUser();

    const wrong = await api.login(user.email, 'wrong').expect(401, invalid);
    const unknown = await api.login('nobody@example.com').expect(401, invalid);

    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect(unknown.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    ['an invalid email', { email: 'nope', password }],
    ['an empty password', { email: 'a@example.com', password: '' }],
    ['an extra field', { email: 'a@example.com', password, admin: true }],
  ])('rejects %s', async (_name, body) => {
    await api.http().post('/api/v1/auth/login').send(body).expect(400);
  });

  it('limits repeated login attempts', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await api.login('nobody@example.com').expect(401);
    }

    const response = await api.login('nobody@example.com').expect(429);

    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});
