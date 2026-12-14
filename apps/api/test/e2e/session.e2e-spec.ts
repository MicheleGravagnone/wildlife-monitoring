import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/auth/password.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { useTestApp } from '../support/test-app.js';

const password = 'correct horse battery';
const invalid = {
  statusCode: 401,
  message: 'Invalid email or password',
  error: 'Unauthorized',
};

describe('Session HTTP API', () => {
  const api = useTestApp();
  const userIds: string[] = [];

  // Registered after useTestApp, so it runs before the app is closed.
  afterEach(async () => {
    await api
      .get(PrismaService)
      .user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
  });

  async function createUser() {
    const user = await api.get(PrismaService).user.create({
      data: {
        name: 'Ada',
        surname: 'Nowak',
        email: `e2e-${randomUUID()}@example.com`,
        emailVerified: true,
        role: 'DEVELOPER',
        passwordHash: await hashPassword(password),
      },
    });
    userIds.push(user.id);
    const {
      passwordHash: _hash,
      emailVerified: _verified,
      ...publicUser
    } = user;
    return publicUser;
  }

  const login = (email: string, secret = password) =>
    api.http().post('/api/v1/auth/login').send({ email, password: secret });

  const me = (cookie?: string) => {
    const request = api.http().get('/api/v1/auth/me');
    return cookie ? request.set('Cookie', cookie) : request;
  };

  async function signIn() {
    const user = await createUser();
    const response = await login(user.email).expect(200);
    const setCookie = response.headers['set-cookie']![0]!;
    return { user, response, setCookie, cookie: setCookie.split(';')[0]! };
  }

  it('logs in and sets a locked-down session cookie', async () => {
    const { user, response, setCookie } = await signIn();

    expect(response.body).toStrictEqual(user);
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(setCookie).toMatch(/^wm_session=[\w-]{43};/);
    expect(setCookie).toContain('Max-Age=604800');
    expect(setCookie).toContain('Path=/api;');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
  });

  it('stores only a hash of the session token', async () => {
    const { user, cookie } = await signIn();

    const [session] = await api
      .get(PrismaService)
      .session.findMany({ where: { userId: user.id } });

    expect(session!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(cookie).not.toContain(session!.tokenHash);
  });

  it('normalizes the email', async () => {
    const user = await createUser();

    await login(`  ${user.email.toUpperCase()} `).expect(200, user);
  });

  it('returns the current user only with a valid cookie', async () => {
    const { user, cookie } = await signIn();

    await me(cookie).expect(200, user);
    await me().expect(401);
    await me('wm_session=unknown').expect(401);
    await me('wm_session=j:{"a":1}').expect(401);
  });

  it('rejects an expired session', async () => {
    const { user, cookie } = await signIn();
    await api.get(PrismaService).session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await me(cookie).expect(401);
  });

  it('revokes the session on logout', async () => {
    const { cookie } = await signIn();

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
    const user = await createUser();

    const wrong = await login(user.email, 'wrong').expect(401, invalid);
    const unknown = await login('nobody@example.com').expect(401, invalid);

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
      await login('nobody@example.com').expect(401);
    }

    const response = await login('nobody@example.com').expect(429);

    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});
