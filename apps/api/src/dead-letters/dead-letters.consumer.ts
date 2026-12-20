import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  CAPTURES_RAW_DLQ,
  DETECTIONS_CLASSIFIED_DLQ,
} from '../rabbitmq/rabbitmq.constants.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { parseDeadLetter } from './dead-letter-parser.js';
import { DeadLettersService } from './dead-letters.service.js';

// A DLQ has no delivery limit and no second DLX, so a requeue loops until the
// store succeeds. The pause keeps a DB outage from becoming a hot loop.
export const REQUEUE_DELAY_MS = 2_000;
// Small, so few messages wait unacked behind one that keeps failing
const PREFETCH = 2;

// Bounds the metric's label values: reason is read from a message header
const KNOWN_REASONS = new Set([
  'rejected',
  'delivery_limit',
  'expired',
  'maxlen',
]);

@Injectable()
export class DeadLettersConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeadLettersConsumer.name);

  constructor(
    private readonly service: DeadLettersService,
    private readonly rabbitmq: RabbitmqService,
    private readonly metrics: MetricsService,
  ) {}

  onApplicationBootstrap() {
    for (const queue of [CAPTURES_RAW_DLQ, DETECTIONS_CLASSIFIED_DLQ]) {
      this.rabbitmq.consume(
        queue,
        (msg, ch) => this.handleMessage(queue, msg, ch),
        PREFETCH,
      );
    }
  }

  async handleMessage(
    queue: string,
    msg: ConsumeMessage,
    channel: ConfirmChannel,
  ): Promise<void> {
    const data = parseDeadLetter(msg, queue);
    try {
      const { created } = await this.service.store(data);
      channel.ack(msg);
      // Counted only for a new row: a replayed delivery is not a new dead letter
      if (created) {
        this.metrics.recordDeadLetter(
          queue,
          KNOWN_REASONS.has(data.reason) ? data.reason : 'other',
        );
      }
      this.logger.warn(
        `Dead letter from ${queue} (${data.reason}, event ${data.eventId ?? 'unknown'}) ${created ? 'stored' : 'already stored'}`,
      );
    } catch (err) {
      // Nacking with requeue=false would destroy the message: nothing
      // dead-letters out of a DLQ. Put it back and retry instead, after a
      // pause during which the message stays unacked.
      this.logger.error(
        `Failed to store dead letter from ${queue}, requeueing in ${REQUEUE_DELAY_MS} ms: ${String(err)}`,
      );
      await new Promise((resolve) => setTimeout(resolve, REQUEUE_DELAY_MS));
      channel.nack(msg, false, true);
    }
  }
}
