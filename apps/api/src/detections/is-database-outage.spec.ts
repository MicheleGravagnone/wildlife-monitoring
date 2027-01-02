import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { isDatabaseOutage } from './is-database-outage.js';

function prismaError(code: string, originalCode?: string) {
  return new Prisma.PrismaClientKnownRequestError('failed', {
    code,
    clientVersion: 'test',
    meta: { driverAdapterError: { cause: { originalCode } } },
  });
}

describe('isDatabaseOutage', () => {
  it.each([
    ['the server cannot be reached', prismaError('P1001')],
    ['the connection is closed', prismaError('P1017')],
    ['a shutdown ends the query', prismaError('P2010', '57P01')],
    ['the server is starting up', prismaError('P2039', '57P03')],
    [
      'connecting times out',
      new Error('Connection terminated due to connection timeout'),
    ],
    ['the connection drops', new Error('Connection terminated unexpectedly')],
  ])('is true when %s', (_, err) => {
    expect(isDatabaseOutage(err)).toBe(true);
  });

  it.each([
    ['a unique constraint fails', prismaError('P2002', '23505')],
    ['a table is missing', prismaError('P2021', '42P01')],
    ['an unrelated error', new Error('boom')],
    ['a value that is not an error', 'Connection terminated unexpectedly'],
  ])('is false for %s', (_, err) => {
    expect(isDatabaseOutage(err)).toBe(false);
  });
});
