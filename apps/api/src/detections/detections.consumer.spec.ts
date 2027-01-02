import {
  BadRequestException,
  ConflictException,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { DETECTIONS_CLASSIFIED_QUEUE } from '../rabbitmq/rabbitmq.constants.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import {
  DetectionsConsumer,
  MAX_ATTEMPTS,
  MAX_OUTAGE_DELAY_MS,
  REQUEUE_DELAY_MS,
} from './detections.consumer.js';
import { DetectionsService } from './detections.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { detection, detectionInput } from '../../test/support/fixtures.js';

function message(body: string): ConsumeMessage {
  return { content: Buffer.from(body) } as ConsumeMessage;
}

describe('DetectionsConsumer', () => {
  const service = { create: vi.fn() };
  const rabbitmq = { consume: vi.fn() };
  const channel = { ack: vi.fn(), nack: vi.fn() };
  const confirmChannel = channel as unknown as ConfirmChannel;
  const validMessage = message(JSON.stringify(detectionInput));
  let consumer: DetectionsConsumer;

  beforeEach(() => {
    vi.resetAllMocks();
    // Keep the expected warnings and errors out of the test output
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    consumer = new DetectionsConsumer(
      service as unknown as DetectionsService,
      rabbitmq as unknown as RabbitmqService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('subscribes to the classified queue and handles delivered messages', async () => {
    service.create.mockResolvedValue({ detection, created: true });

    consumer.onApplicationBootstrap();

    expect(rabbitmq.consume).toHaveBeenCalledWith(
      DETECTIONS_CLASSIFIED_QUEUE,
      expect.any(Function),
    );
    const [, onMessage] = rabbitmq.consume.mock.calls[0];
    await onMessage(validMessage, confirmChannel);
    expect(channel.ack).toHaveBeenCalledWith(validMessage);
  });

  it.each([
    ['a new detection', true],
    ['a duplicate replay', false],
  ])('acknowledges %s', async (_, created) => {
    service.create.mockResolvedValue({ detection, created });

    await consumer.handleMessage(validMessage, confirmChannel);

    expect(service.create).toHaveBeenCalledWith(detectionInput);
    expect(channel.ack).toHaveBeenCalledExactlyOnceWith(validMessage);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it.each([
    ['is not valid JSON', '{not json'],
    [
      'fails schema validation',
      JSON.stringify({ ...detectionInput, confidence: 2 }),
    ],
  ])('dead-letters a message that %s', async (_, body) => {
    const invalid = message(body);

    await consumer.handleMessage(invalid, confirmChannel);

    expect(service.create).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledExactlyOnceWith(invalid, false, false);
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it.each([
    ['dead-letters', 'a bad request', new BadRequestException(), false],
    ['dead-letters', 'a conflict', new ConflictException(), false],
    [
      'dead-letters',
      'a capture older than its deployment',
      new UnprocessableEntityException(),
      false,
    ],
  ])('%s the message on %s', async (_, __, error, requeue) => {
    service.create.mockRejectedValue(error);

    await consumer.handleMessage(validMessage, confirmChannel);

    expect(channel.nack).toHaveBeenCalledExactlyOnceWith(
      validMessage,
      false,
      requeue,
    );
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it('waits, then requeues, a message that failed unexpectedly', async () => {
    vi.useFakeTimers();
    service.create.mockRejectedValue(new Error('Database is down'));

    const handled = consumer.handleMessage(validMessage, confirmChannel);
    await vi.advanceTimersByTimeAsync(REQUEUE_DELAY_MS - 1);
    expect(channel.nack).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await handled;
    expect(channel.nack).toHaveBeenCalledExactlyOnceWith(
      validMessage,
      false,
      true,
    );
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it('dead-letters a message that keeps failing after the last attempt', async () => {
    vi.useFakeTimers();
    service.create.mockRejectedValue(new Error('Constraint we cannot name'));

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      const handled = consumer.handleMessage(validMessage, confirmChannel);
      await vi.advanceTimersByTimeAsync(REQUEUE_DELAY_MS);
      await handled;
    }
    expect(channel.nack).toHaveBeenCalledTimes(MAX_ATTEMPTS - 1);
    expect(channel.nack).toHaveBeenLastCalledWith(validMessage, false, true);

    await consumer.handleMessage(validMessage, confirmChannel);
    expect(channel.nack).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(channel.nack).toHaveBeenLastCalledWith(validMessage, false, false);
  });

  const unreachable = new Prisma.PrismaClientKnownRequestError('unreachable', {
    code: 'P1001',
    clientVersion: 'test',
  });

  // Handles the message once and checks it is requeued after exactly `delay`
  async function expectRequeueAfter(delay: number) {
    channel.nack.mockClear();
    const handled = consumer.handleMessage(validMessage, confirmChannel);
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(channel.nack).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await handled;
    expect(channel.nack).toHaveBeenCalledExactlyOnceWith(
      validMessage,
      false,
      true,
    );
  }

  it('backs off and never gives up while the database is unavailable', async () => {
    vi.useFakeTimers();
    service.create.mockRejectedValue(unreachable);

    const delays = [2_000, 4_000, 8_000, 16_000];
    const capped = Array<number>(MAX_ATTEMPTS).fill(MAX_OUTAGE_DELAY_MS);
    for (const delay of [...delays, ...capped]) {
      await expectRequeueAfter(delay);
    }
  });

  it('starts the backoff again once the message succeeds', async () => {
    vi.useFakeTimers();
    service.create.mockRejectedValue(unreachable);
    await expectRequeueAfter(REQUEUE_DELAY_MS);
    await expectRequeueAfter(REQUEUE_DELAY_MS * 2);

    service.create.mockResolvedValueOnce({ detection, created: true });
    await consumer.handleMessage(validMessage, confirmChannel);

    await expectRequeueAfter(REQUEUE_DELAY_MS);
  });

  it('forgets earlier failures once the message succeeds', async () => {
    vi.useFakeTimers();
    service.create.mockRejectedValueOnce(new Error('blip'));
    service.create.mockResolvedValue({ detection, created: true });

    const failed = consumer.handleMessage(validMessage, confirmChannel);
    await vi.advanceTimersByTimeAsync(REQUEUE_DELAY_MS);
    await failed;
    await consumer.handleMessage(validMessage, confirmChannel);
    expect(channel.ack).toHaveBeenCalledTimes(1);

    // A later failure starts from one again, so it requeues instead of giving up
    service.create.mockRejectedValue(new Error('blip'));
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      const handled = consumer.handleMessage(validMessage, confirmChannel);
      await vi.advanceTimersByTimeAsync(REQUEUE_DELAY_MS);
      await handled;
    }
    expect(channel.nack).not.toHaveBeenCalledWith(validMessage, false, false);
  });
});
