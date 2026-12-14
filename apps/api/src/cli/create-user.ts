import { Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loginSchema } from '../auth/dto/login.dto.js';
import { hashPassword } from '../auth/password.js';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const USAGE = `Usage: npm run user:create -- --email <email> --name <name> --surname <surname> --role <${Object.values(Role).join('|')}>
The password is read from stdin: typed at a prompt, or piped in.`;

/** A failure with a message that is safe to print. */
export class CliError extends Error {}

const userSchema = z.object({
  // The same rule as login, or a new user could never sign in.
  email: loginSchema.shape.email,
  name: z.string().trim().min(1),
  surname: z.string().trim().min(1),
  role: z.enum(Role),
});

// Not trimmed: login compares the password exactly as sent.
const passwordSchema = z.string().min(12).max(1024);

export type NewUser = z.infer<typeof userSchema>;

export function parseUserArgs(argv: string[]): NewUser {
  let values: Record<string, string | undefined>;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        surname: { type: 'string' },
        role: { type: 'string' },
      },
    }));
  } catch {
    // parseArgs quotes the offending argument, which may be a password.
    throw new CliError(
      `Unknown or incomplete argument. Never pass the password as an argument.\n${USAGE}`,
    );
  }

  const parsed = userSchema.safeParse(values);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `--${String(issue.path[0])}: ${issue.message}`,
    );
    throw new CliError([...problems, USAGE].join('\n'));
  }
  return parsed.data;
}

export function parsePassword(value: string): string {
  const parsed = passwordSchema.safeParse(value);
  if (!parsed.success) {
    throw new CliError('Password must be 12 to 1024 characters long');
  }
  return parsed.data;
}

type Input = NodeJS.ReadableStream & { isTTY?: boolean };

/** Reads one line typed at a terminal, without showing it. */
function promptHidden(input: Input, output: NodeJS.WritableStream) {
  // readline puts the terminal in raw mode, so only it could echo the keys,
  // and what it writes is thrown away.
  const discard = new Writable({
    write: (_chunk, _encoding, done) => done(),
  });
  const readline = createInterface({
    input,
    output: discard,
    terminal: true,
    historySize: 0,
  });
  output.write('Password: ');

  return new Promise<string>((resolve, reject) => {
    const cancel = () => reject(new CliError('Cancelled'));
    readline.once('line', (line) => {
      resolve(line);
      readline.close();
    });
    readline.once('SIGINT', () => readline.close());
    // Ctrl+C and Ctrl+D end up here; after a line, reject does nothing.
    readline.once('close', () => {
      output.write('\n');
      cancel();
    });
  });
}

async function readPiped(input: Input) {
  const chunks: Buffer[] = [];
  for await (const chunk of input) chunks.push(Buffer.from(chunk));
  const password = Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
  if (/[\r\n]/.test(password)) {
    throw new CliError('Expected the password on a single line');
  }
  return password;
}

export function readPassword(
  input: Input,
  output: NodeJS.WritableStream,
): Promise<string> {
  return input.isTTY ? promptHidden(input, output) : readPiped(input);
}

type UserStore = Pick<PrismaService, 'user' | '$disconnect'>;

export async function createUser(
  prisma: UserStore,
  user: NewUser,
  password: string,
): Promise<{ id: string }> {
  const passwordHash = await hashPassword(password);
  try {
    return await prisma.user.create({
      data: { ...user, passwordHash, emailVerified: true },
      select: { id: true },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new CliError(`A user with email ${user.email} already exists`);
    }
    throw error;
  }
}

/** Prisma puts the query, hash included, in some messages: print none of it. */
function describeError(error: unknown): string {
  if (error instanceof CliError) return error.message;
  const { code, name } = error as { code?: string; name?: string };
  return `Could not create the user (${code ?? name ?? 'unknown error'})`;
}

/** Returns the process exit code. */
export async function run(
  argv: string[],
  io: {
    input: Input;
    output: NodeJS.WritableStream;
    connect: () => UserStore;
  },
): Promise<number> {
  let prisma: UserStore | undefined;
  try {
    // Flags first, so a typo is reported before asking for the password.
    const user = parseUserArgs(argv);
    const password = parsePassword(await readPassword(io.input, io.output));
    prisma = io.connect();
    const { id } = await createUser(prisma, user, password);
    io.output.write(`Created ${user.role} ${user.email} (${id})\n`);
    return 0;
  } catch (error) {
    io.output.write(`${describeError(error)}\n`);
    return 1;
  } finally {
    // An open connection pool would keep the process from exiting.
    await prisma?.$disconnect();
  }
}

// False when a test imports this file.
if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    input: process.stdin,
    output: process.stderr,
    connect: () => new PrismaService(),
  });
}
