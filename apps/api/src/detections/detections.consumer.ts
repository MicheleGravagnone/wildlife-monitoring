import { OnApplicationBootstrap, Injectable, Logger, BadRequestException, ConflictException } from "@nestjs/common"
import { RabbitmqService } from "../rabbitmq/rabbitmq.service.js";
import { DETECTIONS_CLASSIFIED_QUEUE } from "../rabbitmq/rabbitmq.constants.js";
import type { ConfirmChannel, ConsumeMessage } from "amqplib";
import { createDetectionSchema } from "./dto/create-detection.dto.js";
import { DetectionsService } from "./detections.service.js";

@Injectable()
export class DetectionsConsumer implements OnApplicationBootstrap {
    private readonly logger = new Logger(DetectionsConsumer.name);

    constructor(private readonly service: DetectionsService, private readonly rabbitmq: RabbitmqService) {}

    onApplicationBootstrap() {
        this.rabbitmq.consume(DETECTIONS_CLASSIFIED_QUEUE, (msg, ch) => this.handleMessage(msg, ch));
    }

    async handleMessage(msg: ConsumeMessage, channel: ConfirmChannel): Promise<void> {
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
            this.logger.warn(`Rejected invalid detection payload: ${parsed.error.message}`);
            channel.nack(msg, false, false);
            return;
        }

        try {
            const { created } = await this.service.create(parsed.data);
            channel.ack(msg);
            this.logger.log(
                `Processed detection ${parsed.data.eventId} (${created ? 'created' : 'duplicate replay'})`,
            );
        } catch (err) {
            if (err instanceof BadRequestException || err instanceof ConflictException) {
                this.logger.warn(`Rejected detection ${parsed.data.eventId}: ${err.message}`);
                channel.nack(msg, false, false);
            } else {
                this.logger.error(
                    `Failed to process detection ${parsed.data.eventId}, requeueing: ${String(err)}`,
                );
                channel.nack(msg, false, true);
            }
            return;
        }
    }
}