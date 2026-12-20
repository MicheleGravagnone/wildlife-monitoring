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

type Death = {
  queue?: string;
  reason?: string;
  count?: number;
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
  const fingerprint = createHash('sha256')
    .update(`${queue}\n${deadLetteredAt.toISOString()}\n${payload}`)
    .digest('hex');

  return {
    queue,
    fingerprint,
    deadLetteredAt,
    ...readIds(payload),
    reason: death?.reason ?? 'unknown',
    attempts:
      typeof death?.count === 'number' && death.count >= 1 ? death.count : 1,
    payload,
  };
}
