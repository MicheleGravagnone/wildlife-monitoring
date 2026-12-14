import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { verifyPassword } from '../auth/password.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  CliError,
  parsePassword,
  parseUserArgs,
  readPassword,
  run,
} from './create-user.js';

const PASSWORD = 'correct horse battery';

const flags = (changes: Record<string, string | undefined> = {}) =>
  Object.entries({
    email: 'ada@example.com',
    name: 'Ada',
    surname: 'Nowak',
    role: 'DEVELOPER',
    ...changes,
  }).flatMap(([flag, value]) =>
    value === undefined ? [] : [`--${flag}`, value],
  );

function piped(content: string) {
  const input = new PassThrough();
  input.end(content);
  return input;
}

describe('parseUserArgs', () => {
  it('normalizes the email as login does and trims the names', () => {
    const user = parseUserArgs(
      flags({
        email: '  Ada@Example.COM ',
        name: ' Ada ',
        role: 'ADMINISTRATOR',
      }),
    );

    expect(user).toStrictEqual({
      email: 'ada@example.com',
      name: 'Ada',
      surname: 'Nowak',
      role: 'ADMINISTRATOR',
    });
  });

  it.each([
    ['email', 'not-an-email'],
    ['email', undefined],
    ['name', '   '],
    ['surname', ''],
    ['role', 'developer'],
    ['role', 'OWNER'],
    ['role', undefined],
  ])('rejects --%s %j', (flag, value) => {
    expect(() => parseUserArgs(flags({ [flag]: value }))).toThrow(`--${flag}:`);
  });

  it.each([
    ['--password', 'hunter2-hunter2'],
    ['--password=hunter2-hunter2'],
    ['hunter2-hunter2'],
  ])('rejects a password argument without repeating it: %s', (...extra) => {
    let thrown: unknown;
    try {
      parseUserArgs([...flags(), ...extra]);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as Error).message).not.toContain('hunter2');
  });
});

describe('parsePassword', () => {
  it.each([12, 1024])('accepts %d characters', (length) => {
    expect(parsePassword('a'.repeat(length))).toHaveLength(length);
  });

  it.each([0, 11, 1025])('rejects %d characters', (length) => {
    expect(() => parsePassword('a'.repeat(length))).toThrow(CliError);
  });

  it('keeps surrounding spaces', () => {
    expect(parsePassword('  twelve chars  ')).toBe('  twelve chars  ');
  });
});

describe('readPassword', () => {
  it.each(['', '\n', '\r\n'])('strips a piped line ending %j', async (end) => {
    await expect(
      readPassword(piped(`${PASSWORD}${end}`), new PassThrough()),
    ).resolves.toBe(PASSWORD);
  });

  it('rejects more than one piped line', async () => {
    await expect(
      readPassword(piped('first\nsecond\n'), new PassThrough()),
    ).rejects.toThrow('single line');
  });

  function terminal() {
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: vi.fn(),
    });
    const output = new PassThrough();
    return { input, output, shown: text(output) };
  }

  it('does not echo what is typed at a terminal', async () => {
    const { input, output, shown } = terminal();
    const password = readPassword(input, output);
    input.write(`${PASSWORD}\r`);

    await expect(password).resolves.toBe(PASSWORD);
    output.end();
    await expect(shown).resolves.toBe('Password: \n');
    expect(input.setRawMode).toHaveBeenLastCalledWith(false);
  });

  it.each([
    ['Ctrl+C', '\u0003'],
    ['Ctrl+D', '\u0004'],
  ])('is cancelled by %s', async (_key, byte) => {
    const { input, output } = terminal();
    const password = readPassword(input, output);
    input.write(byte);

    await expect(password).rejects.toThrow('Cancelled');
  });
});

describe('run', () => {
  const create = vi.fn();
  const $disconnect = vi.fn();
  const connect = vi.fn(() => ({ user: { create }, $disconnect }) as never);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function execute(argv = flags(), password = PASSWORD) {
    const output = new PassThrough();
    const written = text(output);
    const code = await run(argv, { input: piped(password), output, connect });
    output.end();
    return { code, output: await written };
  }

  it('stores a verified user with a hashed password', async () => {
    create.mockResolvedValue({ id: 'new-id' });

    const result = await execute();

    expect(result).toEqual({
      code: 0,
      output: 'Created DEVELOPER ada@example.com (new-id)\n',
    });
    const { data } = create.mock.calls[0]![0];
    expect(data).toEqual({
      email: 'ada@example.com',
      name: 'Ada',
      surname: 'Nowak',
      role: 'DEVELOPER',
      emailVerified: true,
      passwordHash: expect.any(String),
    });
    await expect(verifyPassword(PASSWORD, data.passwordHash)).resolves.toBe(
      true,
    );
    expect($disconnect).toHaveBeenCalledOnce();
  });

  it('reports a duplicate email and disconnects', async () => {
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint violation', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );

    await expect(execute()).resolves.toEqual({
      code: 1,
      output: 'A user with email ada@example.com already exists\n',
    });
    expect($disconnect).toHaveBeenCalledOnce();
  });

  it('never prints the message of an unexpected database error', async () => {
    create.mockRejectedValue(new Error(`passwordHash: scrypt$secret`));

    await expect(execute()).resolves.toEqual({
      code: 1,
      output: 'Could not create the user (Error)\n',
    });
    expect($disconnect).toHaveBeenCalledOnce();
  });

  it.each([
    ['bad flags', flags({ role: 'OWNER' }), PASSWORD],
    ['a short password', flags(), 'too short'],
  ])('does not touch the database for %s', async (_case, argv, password) => {
    const result = await execute(argv, password);

    expect(result.code).toBe(1);
    expect(result.output).not.toContain(password);
    expect(connect).not.toHaveBeenCalled();
  });
});
