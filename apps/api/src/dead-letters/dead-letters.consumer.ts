import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  CAPTURES_RAW_DLQ,
  DETECTIONS_CLASSIFIED_DLQ,
} from '../rabbitmq/rabbitmq.constants.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { parseDeadLetter } from './dead-letter-parser.js';
import { DeadLettersService } from './dead-letters.service.js';

@Injectable()
export class DeadLettersConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeadLettersConsumer.name);

  constructor(
    private readonly service: DeadLettersService,
    private readonly rabbitmq: RabbitmqService,
  ) {}

  onApplicationBootstrap() {
    for (const queue of [CAPTURES_RAW_DLQ, DETECTIONS_CLASSIFIED_DLQ]) {
      this.rabbitmq.consume(queue, (msg, ch) =>
        this.handleMessage(queue, msg, ch),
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
      this.logger.warn(
        `Dead letter from ${queue} (${data.reason}, event ${data.eventId ?? 'unknown'}) ${created ? 'stored' : 'already stored'}`,
      );
    } catch (err) {
      // Nacking with requeue=false would destroy the message: nothing
      // dead-letters out of a DLQ. Put it back and retry instead.
      this.logger.error(
        `Failed to store dead letter from ${queue}, requeueing: ${String(err)}`,
      );
      channel.nack(msg, false, true);
    }
  }
}
