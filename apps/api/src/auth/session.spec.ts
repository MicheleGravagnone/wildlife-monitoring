import { sessionCookieOptions } from './session.js';

describe('sessionCookieOptions', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['true', 'development', true],
    ['false', 'production', false],
    [undefined, 'production', true],
    [undefined, 'development', false],
  ])('COOKIE_SECURE=%s in %s gives secure=%s', (value, env, secure) => {
    vi.stubEnv('COOKIE_SECURE', value);
    vi.stubEnv('NODE_ENV', env);

    expect(sessionCookieOptions()).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      path: '/api',
      secure,
    });
  });

  it('refuses any other value', () => {
    vi.stubEnv('COOKIE_SECURE', 'yes');

    expect(() => sessionCookieOptions()).toThrow('COOKIE_SECURE');
  });
});
