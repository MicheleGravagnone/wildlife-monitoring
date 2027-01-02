import { Prisma } from '../generated/prisma/client.js';

// Cannot reach the server, connection closed
const OUTAGE_PRISMA_CODES = new Set(['P1001', 'P1017']);
// Postgres: terminated by a shutdown, still starting up
const OUTAGE_SQL_STATES = new Set(['57P01', '57P03']);
// Thrown by the pg driver as a plain Error, without any code
const OUTAGE_MESSAGES = new Set([
  'Connection terminated due to connection timeout',
  'Connection terminated unexpectedly',
]);

type DriverMeta = {
  driverAdapterError?: { cause?: { originalCode?: string } };
};

/**
 * True when the database is unavailable, so the same message will work later.
 * Deliberately narrow: a bad message counted as an outage is requeued forever.
 */
export function isDatabaseOutage(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const meta = err.meta as DriverMeta | undefined;
    const sqlState = meta?.driverAdapterError?.cause?.originalCode;
    return (
      OUTAGE_PRISMA_CODES.has(err.code) ||
      (sqlState !== undefined && OUTAGE_SQL_STATES.has(sqlState))
    );
  }
  return err instanceof Error && OUTAGE_MESSAGES.has(err.message);
}
