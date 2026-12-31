import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import {
  AmqpConnectionManager,
  ChannelWrapper,
  connect,
} from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { config } from 'dotenv';
import {
  CAPTURE_RAW_ROUTING_KEY,
  WILDLIFE_EXCHANGE,
} from './rabbitmq.constants.js';

config({ path: ['.env', '../../.env'], quiet: true });

export type CaptureMessage = {
  eventId: string;
  deploymentId: string;
  capturedAt: string;
  imageKey: string;
};

@Injectable()
export class RabbitmqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitmqService.name);
  private readonly connectionString: string;
  private connection?: AmqpConnectionManager;
  private channel?: ChannelWrapper;
  private readonly consumerChannels: ChannelWrapper[] = [];

  constructor() {
    const connectionString = process.env.RABBITMQ_URL;
    if (!connectionString) throw new Error('RABBITMQ_URL is required');
    this.connectionString = connectionString;
  }

  onModuleInit() {
    this.connection = connect([this.connectionString]);
    this.connection.on('connect', () =>
      this.logger.log('Connected to RabbitMQ'),
    );
    this.connection.on('disconnect', ({ err }) =>
      this.logger.warn(
        `Disconnected from RabbitMQ: ${err?.message ?? 'unknown'}`,
      ),
    );
    this.channel = this.connection.createChannel({
      confirm: true,
    });
  }

  async onModuleDestroy() {
    await Promise.all(this.consumerChannels.map((ch) => ch.close()));
    await this.channel?.close();
    await this.connection?.close();
  }

  isConnected(): boolean {
    return this.connection?.isConnected() ?? false;
  }

  async publishCapture(message: CaptureMessage): Promise<void> {
    if (!this.channel) throw new Error('RabbitMQ channel is not initialized');
    await this.channel.publish(
      WILDLIFE_EXCHANGE,
      CAPTURE_RAW_ROUTING_KEY,
      Buffer.from(JSON.stringify(message)),
      {
        persistent: true,
        contentType: 'application/json',
        messageId: message.eventId,
        timeout: 5000,
      },
    );
  }

  consume(
    queue: string,
    handler: (msg: ConsumeMessage, channel: ConfirmChannel) => Promise<void>,
    prefetch = 10,
  ): void {
    if (!this.connection) throw new Error('RabbitMQ is not initialized');
    const consumerChannel = this.connection.createChannel({
      confirm: true,
      setup: async (channel: ConfirmChannel) => {
        await channel.prefetch(prefetch);
        await channel.consume(
          queue,
          (msg) => {
            if (!msg) return;
            handler(msg, channel).catch((err: unknown) => {
              this.logger.error(
                `Unhandled error consuming from ${queue}: ${String(err)}`,
              );
              channel.nack(msg, false, true);
            });
          },
          { noAck: false },
        );
      },
    });
    this.consumerChannels.push(consumerChannel);
  }
}
