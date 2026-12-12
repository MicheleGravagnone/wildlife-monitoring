import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { DETECTIONS_CLASSIFIED_QUEUE } from '../rabbitmq/rabbitmq.constants.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { DetectionsConsumer } from './detections.consumer.js';
import { DetectionsService } from './detections.service.js';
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
    // Keep the expected warnings and errors out of the test output.
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    consumer = new DetectionsConsumer(
      service as unknown as DetectionsService,
      rabbitmq as unknown as RabbitmqService,
    );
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
    ['requeues', 'an unexpected error', new Error('Database is down'), true],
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
});
