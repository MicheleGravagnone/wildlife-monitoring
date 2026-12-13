import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, type Capture } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { CreateCaptureDto } from './dto/create-capture.dto.js';

export type CaptureAccepted = {
  eventId: string;
  status: 'QUEUED';
};

export function buildImageKey(
  deploymentId: string,
  capturedAt: string,
  eventId: string,
): string {
  const [year, month, day] = new Date(capturedAt)
    .toISOString()
    .slice(0, 10)
    .split('-');
  return `captures/${deploymentId}/${year}/${month}/${day}/${eventId}.jpg`;
}

export function isJpeg(buffer: Buffer): boolean {
  return (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  );
}

@Injectable()
export class CapturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly rabbitmq: RabbitmqService,
  ) {}

  async ingest(dto: CreateCaptureDto, image: Buffer): Promise<CaptureAccepted> {
    const existing = await this.findByEventId(dto.eventId);
    if (existing) return this.resume(existing, dto);

    const deployment = await this.prisma.deployment.findUnique({
      where: { id: dto.deploymentId },
    });
    if (!deployment) {
      throw new UnprocessableEntityException(
        'Referenced deployment does not exist',
      );
    }
    if (Date.parse(dto.capturedAt) < deployment.installedAt.getTime()) {
      throw new UnprocessableEntityException(
        'Capture time precedes the deployment installation',
      );
    }

    const imageKey = buildImageKey(
      dto.deploymentId,
      dto.capturedAt,
      dto.eventId,
    );
    await this.storage.uploadImage(imageKey, image, 'image/jpeg');

    let capture: Capture;
    try {
      capture = await this.prisma.capture.create({
        data: {
          eventId: dto.eventId,
          deploymentId: dto.deploymentId,
          capturedAt: dto.capturedAt,
          imageKey,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const winner = await this.findByEventId(dto.eventId);
        if (winner) return this.resume(winner, dto);
        throw new ConflictException();
      }
      throw err;
    }
    return this.publish(capture);
  }

  private findByEventId(eventId: string): Promise<Capture | null> {
    return this.prisma.capture.findUnique({ where: { eventId } });
  }

  private async resume(
    capture: Capture,
    dto: CreateCaptureDto,
  ): Promise<CaptureAccepted> {
    if (
      capture.deploymentId !== dto.deploymentId ||
      capture.capturedAt.getTime() !== Date.parse(dto.capturedAt)
    ) {
      throw new ConflictException(
        'Event ID was already used for a different capture',
      );
    }
    if (capture.publishedAt !== null) {
      return { eventId: capture.eventId, status: 'QUEUED' };
    }
    return this.publish(capture);
  }

  private async publish(capture: Capture): Promise<CaptureAccepted> {
    await this.rabbitmq.publishCapture({
      eventId: capture.eventId,
      deploymentId: capture.deploymentId,
      capturedAt: capture.capturedAt.toISOString(),
      imageKey: capture.imageKey,
    });
    await this.prisma.capture.update({
      where: { id: capture.id },
      data: { publishedAt: new Date() },
    });
    return { eventId: capture.eventId, status: 'QUEUED' };
  }
}
