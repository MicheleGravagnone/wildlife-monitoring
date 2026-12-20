import { createHash } from 'node:crypto';
import type { ConsumeMessage } from 'amqplib';
import { z } from 'zod';

export type DeadLetterData = {
  queue: string;
  fingerprint: string;
  deadLetteredAt: Date;
  eventId: string | null;
  deploymentId: string | null;
  reason: string;
  attempts: number;
  payload: string;
};

// Only the fields we read; everything else in the payload is ignored
const payloadIdsSchema = z.object({
  eventId: z.uuid().nullish().catch(null),
  deploymentId: z.string().nullish().catch(null),
});

// Postgres TEXT rejects NUL, and a DLQ is exactly where binary garbage lands
const MAX_PAYLOAD_CHARS = 65_536;
const TRUNCATION_MARK = '…[truncated]';

type Death = {
  queue?: string;
  reason?: string;
  time?: unknown;
};

function firstDeath(msg: ConsumeMessage): Death | undefined {
  const deaths: unknown = msg.properties.headers?.['x-death'];
  // RabbitMQ keeps the most recent death first
  return Array.isArray(deaths) ? (deaths[0] as Death | undefined) : undefined;
}

// amqplib decodes AMQP timestamps as { '!': 'timestamp', value: <seconds> }
function toDate(time: unknown, fallback: Date): Date {
  if (time instanceof Date) return time;
  if (typeof time === 'object' && time !== null && 'value' in time) {
    const seconds = Number(time.value);
    if (Number.isFinite(seconds)) return new Date(seconds * 1000);
  }
  return fallback;
}

function readIds(payload: string): {
  eventId: string | null;
  deploymentId: string | null;
} {
  try {
    const ids = payloadIdsSchema.parse(JSON.parse(payload));
    return {
      eventId: ids.eventId ?? null,
      deploymentId: ids.deploymentId ?? null,
    };
  } catch {
    return { eventId: null, deploymentId: null };
  }
}

function storablePayload(raw: string): string {
  const clean = raw.replaceAll('\u0000', '\uFFFD');
  return clean.length > MAX_PAYLOAD_CHARS
    ? clean.slice(0, MAX_PAYLOAD_CHARS) + TRUNCATION_MARK
    : clean;
}

// RabbitMQ counts failed deliveries in x-delivery-count; x-death[].count only
// counts dead-letterings, so it is always 1 for a delivery-limit death
function readAttempts(msg: ConsumeMessage): number {
  const count: unknown = msg.properties.headers?.['x-delivery-count'];
  return typeof count === 'number' && Number.isInteger(count) && count >= 1
    ? count
    : 1;
}

/**
 * Turns a message from a dead-letter queue into a row. Never throws: a
 * message that cannot be understood is still stored, with what we could read.
 */
export function parseDeadLetter(
  msg: ConsumeMessage,
  queue: string,
  now: Date = new Date(),
): DeadLetterData {
  const death = firstDeath(msg);
  const payload = msg.content.toString('utf8');
  const deadLetteredAt = toDate(death?.time, now);
  // Built only from what is the same on every delivery of this message. The
  // fallback time is left out, or a replay would hash differently and be
  // stored twice. The full bytes are hashed, not the truncated text.
  const fingerprint = createHash('sha256')
    .update(queue)
    .update('\n')
    .update(death?.time === undefined ? '' : deadLetteredAt.toISOString())
    .update('\n')
    .update(msg.content)
    .digest('hex');

  return {
    queue,
    fingerprint,
    deadLetteredAt,
    ...readIds(payload),
    reason: death?.reason ?? 'unknown',
    attempts: readAttempts(msg),
    payload: storablePayload(payload),
  };
}
