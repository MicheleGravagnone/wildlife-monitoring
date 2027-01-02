import {
  OnApplicationBootstrap,
  Injectable,
  Logger,
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { DETECTIONS_CLASSIFIED_QUEUE } from '../rabbitmq/rabbitmq.constants.js';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { createDetectionSchema } from './dto/create-detection.dto.js';
import { DetectionsService } from './detections.service.js';
import { isDatabaseOutage } from './is-database-outage.js';

// A nack with requeue=true never counts toward x-delivery-limit, so without
// our own cap a persistent error would redeliver the message forever.
export const MAX_ATTEMPTS = 5;
// Pause before each requeue, so a database outage is not a hot loop
export const REQUEUE_DELAY_MS = 2_000;
// During an outage the pause doubles from REQUEUE_DELAY_MS up to this
export const MAX_OUTAGE_DELAY_MS = 30_000;

@Injectable()
export class DetectionsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(DetectionsConsumer.name);
  // Failed attempts per eventId. Memory only: a restart gives a message a
  // fresh set of attempts, which is harmless. Entries leave on ack or give-up.
  private readonly failures = new Map<string, number>();
  // Requeues per eventId caused by an outage. Only sets the backoff, never a cap
  private readonly outages = new Map<string, number>();

  constructor(
    private readonly service: DetectionsService,
    private readonly rabbitmq: RabbitmqService,
  ) {}

  onApplicationBootstrap() {
    this.rabbitmq.consume(DETECTIONS_CLASSIFIED_QUEUE, (msg, ch) =>
      this.handleMessage(msg, ch),
    );
  }

  async handleMessage(
    msg: ConsumeMessage,
    channel: ConfirmChannel,
  ): Promise<void> {
    let raw: unknown;
    try {
      raw = JSON.parse(msg.content.toString('utf8'));
    } catch (err) {
      this.logger.warn(`Rejected message with invalid JSON: ${String(err)}`);
      channel.nack(msg, false, false);
      return;
    }

    const parsed = createDetectionSchema.safeParse(raw);
    if (!parsed.success) {
      this.logger.warn(
        `Rejected invalid detection payload: ${parsed.error.message}`,
      );
      channel.nack(msg, false, false);
      return;
    }

    try {
      const { created } = await this.service.create(parsed.data);
      channel.ack(msg);
      this.forget(parsed.data.eventId);
      this.logger.log(
        `Processed detection ${parsed.data.eventId} (${created ? 'created' : 'duplicate replay'})`,
      );
    } catch (err) {
      if (
        err instanceof BadRequestException ||
        err instanceof ConflictException ||
        err instanceof UnprocessableEntityException
      ) {
        this.logger.warn(
          `Rejected detection ${parsed.data.eventId}: ${err.message}`,
        );
        channel.nack(msg, false, false);
        this.forget(parsed.data.eventId);
      } else if (isDatabaseOutage(err)) {
        await this.requeueAfterOutage(msg, channel, parsed.data.eventId, err);
      } else {
        await this.retryOrGiveUp(msg, channel, parsed.data.eventId, err);
      }
      return;
    }
  }

  private forget(eventId: string): void {
    this.failures.delete(eventId);
    this.outages.delete(eventId);
  }

  // The message is fine and the database is not, so no attempt is counted
  private async requeueAfterOutage(
    msg: ConsumeMessage,
    channel: ConfirmChannel,
    eventId: string,
    err: unknown,
  ): Promise<void> {
    const requeues = this.outages.get(eventId) ?? 0;
    const delay = Math.min(
      REQUEUE_DELAY_MS * 2 ** requeues,
      MAX_OUTAGE_DELAY_MS,
    );
    this.outages.set(eventId, requeues + 1);
    this.logger.warn(
      `Database unavailable for detection ${eventId}, requeueing in ${delay} ms: ${String(err)}`,
    );
    await new Promise((resolve) => setTimeout(resolve, delay));
    channel.nack(msg, false, true);
  }

  private async retryOrGiveUp(
    msg: ConsumeMessage,
    channel: ConfirmChannel,
    eventId: string,
    err: unknown,
  ): Promise<void> {
    const attempts = (this.failures.get(eventId) ?? 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      this.forget(eventId);
      this.logger.error(
        `Giving up on detection ${eventId} after ${attempts} attempts, dead-lettering: ${String(err)}`,
      );
      channel.nack(msg, false, false);
      return;
    }
    this.failures.set(eventId, attempts);
    this.logger.error(
      `Failed to process detection ${eventId} (attempt ${attempts}/${MAX_ATTEMPTS}), requeueing in ${REQUEUE_DELAY_MS} ms: ${String(err)}`,
    );
    // The message stays unacked during the pause
    await new Promise((resolve) => setTimeout(resolve, REQUEUE_DELAY_MS));
    channel.nack(msg, false, true);
  }
}
