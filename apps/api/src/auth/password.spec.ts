import { hashPassword, verifyPassword } from './password.js';

describe('password hashing', () => {
  it('verifies the password it hashed', async () => {
    const stored = await hashPassword('correct horse');

    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(stored).not.toContain('correct horse');
    await expect(verifyPassword('correct horse', stored)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const stored = await hashPassword('correct horse');

    await expect(verifyPassword('wrong horse', stored)).resolves.toBe(false);
  });

  it('salts every hash differently', async () => {
    const first = await hashPassword('same');
    const second = await hashPassword('same');

    expect(first).not.toBe(second);
  });

  it.each([
    ['empty', () => ''],
    ['plain text', () => 'secret'],
    ['another algorithm', (s: string) => s.replace('scrypt', 'bcrypt')],
    ['no key', (s: string) => s.slice(0, s.lastIndexOf('$') + 1)],
    ['a truncated key', (s: string) => s.slice(0, -4)],
    ['an extra field', (s: string) => `${s}$x`],
    ['an invalid N', (s: string) => s.replace('$16384$', '$3$')],
    ['a huge N', (s: string) => s.replace('$16384$', '$1073741824$')],
  ])('returns false for a stored hash with %s', async (_name, corrupt) => {
    const stored = corrupt(await hashPassword('secret'));

    await expect(verifyPassword('secret', stored)).resolves.toBe(false);
  });
});
