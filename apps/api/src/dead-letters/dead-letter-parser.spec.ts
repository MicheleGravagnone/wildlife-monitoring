import type { ConsumeMessage } from 'amqplib';
import { parseDeadLetter } from './dead-letter-parser.js';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const now = new Date('2026-12-20T10:00:00.000Z');

function message(body: string, headers: Record<string, unknown> = {}) {
  return {
    content: Buffer.from(body),
    properties: { headers },
  } as ConsumeMessage;
}

const death = (extra: object = {}) => ({
  'x-death': [
    {
      queue: 'captures.raw',
      reason: 'rejected',
      count: 1,
      time: { '!': 'timestamp', value: 1_766_224_800 },
      ...extra,
    },
  ],
});

describe('parseDeadLetter', () => {
  it('reads reason, attempts and time from the headers, and ids from the payload', () => {
    const body = JSON.stringify({ eventId, deploymentId: 'dep-1' });

    const result = parseDeadLetter(
      message(body, { ...death(), 'x-delivery-count': 4 }),
      'q',
      now,
    );

    expect(result).toMatchObject({
      queue: 'q',
      eventId,
      deploymentId: 'dep-1',
      reason: 'rejected',
      attempts: 4,
      payload: body,
    });
    expect(result.deadLetteredAt).toEqual(new Date(1_766_224_800_000));
  });

  it('stores an unreadable payload with null ids', () => {
    const result = parseDeadLetter(message('{not json', death()), 'q', now);

    expect(result).toMatchObject({
      eventId: null,
      deploymentId: null,
      payload: '{not json',
    });
  });

  it('drops an eventId that is not a UUID but keeps the rest', () => {
    const body = JSON.stringify({ eventId: 'nope', deploymentId: 'dep-1' });

    const result = parseDeadLetter(message(body, death()), 'q', now);

    expect(result.eventId).toBeNull();
    expect(result.deploymentId).toBe('dep-1');
  });

  it('falls back to safe defaults without an x-death header', () => {
    const result = parseDeadLetter(message('{}'), 'q', now);

    expect(result).toMatchObject({ reason: 'unknown', attempts: 1 });
    expect(result.deadLetteredAt).toEqual(now);
  });

  it('gives a redelivered copy the same fingerprint and another death a new one', () => {
    const a = parseDeadLetter(message('{}', death()), 'q', now);
    const redelivered = parseDeadLetter(
      message('{}', death()),
      'q',
      new Date(),
    );
    const later = parseDeadLetter(
      message(
        '{}',
        death({ time: { '!': 'timestamp', value: 1_766_300_000 } }),
      ),
      'q',
      now,
    );

    expect(redelivered.fingerprint).toBe(a.fingerprint);
    expect(later.fingerprint).not.toBe(a.fingerprint);
  });

  it('counts attempts from x-delivery-count, not from the x-death count', () => {
    const result = parseDeadLetter(
      message('{}', {
        ...death({ reason: 'delivery_limit' }),
        'x-delivery-count': 4,
      }),
      'q',
      now,
    );
    expect(result.attempts).toBe(4);
  });

  it('replaces NUL bytes so Postgres accepts the payload', () => {
    const result = parseDeadLetter(message('a\u0000b'), 'q', now);
    expect(result.payload).toBe('a\uFFFDb');
  });

  it('truncates a huge payload but still fingerprints all of it', () => {
    const a = parseDeadLetter(message('x'.repeat(70_000) + 'a'), 'q', now);
    const b = parseDeadLetter(message('x'.repeat(70_000) + 'b'), 'q', now);

    expect(a.payload.length).toBeLessThan(66_000);
    expect(a.payload.endsWith('[truncated]')).toBe(true);
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });

  it('gives the same fingerprint to replays of a message without x-death', () => {
    const first = parseDeadLetter(message('{}'), 'q', now);
    const replay = parseDeadLetter(message('{}'), 'q', new Date('2030-01-01'));
    expect(replay.fingerprint).toBe(first.fingerprint);
  });
});
