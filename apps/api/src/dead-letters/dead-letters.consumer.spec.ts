import { Logger } from '@nestjs/common';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  CAPTURES_RAW_DLQ,
  DETECTIONS_CLASSIFIED_DLQ,
} from '../rabbitmq/rabbitmq.constants.js';
import type { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import type { MetricsService } from '../metrics/metrics.service.js';
import {
  DeadLettersConsumer,
  REQUEUE_DELAY_MS,
} from './dead-letters.consumer.js';
import type { DeadLettersService } from './dead-letters.service.js';

const msg = {
  content: Buffer.from('{not json'),
  properties: { headers: {} },
} as ConsumeMessage;

describe('DeadLettersConsumer', () => {
  const service = { store: vi.fn() };
  const rabbitmq = { consume: vi.fn() };
  const metrics = { recordDeadLetter: vi.fn() };
  const channel = { ack: vi.fn(), nack: vi.fn() };
  const ch = channel as unknown as ConfirmChannel;
  let consumer: DeadLettersConsumer;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    consumer = new DeadLettersConsumer(
      service as unknown as DeadLettersService,
      rabbitmq as unknown as RabbitmqService,
      metrics as unknown as MetricsService,
    );
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('subscribes to both dead-letter queues with a small prefetch', () => {
    consumer.onApplicationBootstrap();

    expect(rabbitmq.consume.mock.calls.map(([queue]) => queue)).toEqual([
      CAPTURES_RAW_DLQ,
      DETECTIONS_CLASSIFIED_DLQ,
    ]);
    expect(
      rabbitmq.consume.mock.calls.map(([, , prefetch]) => prefetch),
    ).toEqual([2, 2]);
  });

  it.each([
    ['a new dead letter', true],
    ['a duplicate delivery', false],
  ])('stores then acknowledges %s', async (_, created) => {
    service.store.mockResolvedValue({ created });

    await consumer.handleMessage(CAPTURES_RAW_DLQ, msg, ch);

    expect(service.store).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: CAPTURES_RAW_DLQ,
        payload: '{not json',
      }),
    );
    expect(channel.ack).toHaveBeenCalledExactlyOnceWith(msg);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it('counts a new dead letter but not a duplicate delivery', async () => {
    service.store.mockResolvedValueOnce({ created: true });
    service.store.mockResolvedValueOnce({ created: false });

    await consumer.handleMessage(CAPTURES_RAW_DLQ, msg, ch);
    await consumer.handleMessage(CAPTURES_RAW_DLQ, msg, ch);

    expect(metrics.recordDeadLetter).toHaveBeenCalledExactlyOnceWith(
      CAPTURES_RAW_DLQ,
      'other',
    );
  });

  it('waits before requeueing, and never drops, the message when the database fails', async () => {
    vi.useFakeTimers();
    service.store.mockRejectedValue(new Error('db down'));

    const handled = consumer.handleMessage(CAPTURES_RAW_DLQ, msg, ch);
    await vi.advanceTimersByTimeAsync(REQUEUE_DELAY_MS - 1);
    expect(channel.nack).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await handled;
    expect(channel.nack).toHaveBeenCalledExactlyOnceWith(msg, false, true);
    expect(channel.ack).not.toHaveBeenCalled();
    expect(metrics.recordDeadLetter).not.toHaveBeenCalled();
  });
});
