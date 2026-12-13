import {
  ConflictException,
  Injectable,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, type Detection } from '../generated/prisma/client.js';
import type { UUID } from 'node:crypto';
import type { CreateDetectionDto } from './dto/create-detection.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  StorageService,
  type SignedImageUrl,
} from '../storage/storage.service.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';

export type DetectionPage = {
  items: Detection[];
  page: number;
  pageSize: number;
  total: number;
};

export type CreateDetectionResult = {
  detection: Detection;
  created: boolean;
};

function matchesExistingDetection(
  existing: Detection,
  dto: CreateDetectionDto,
): boolean {
  return (
    existing.eventId === dto.eventId &&
    existing.deploymentId === dto.deploymentId &&
    existing.capturedAt.getTime() === Date.parse(dto.capturedAt) &&
    existing.classificationStatus === dto.classificationStatus &&
    existing.speciesLabel === dto.speciesLabel &&
    existing.confidence === dto.confidence &&
    existing.imageKey === (dto.imageKey ?? null) &&
    existing.modelVersion === dto.modelVersion &&
    existing.classifiedAt.getTime() === Date.parse(dto.classifiedAt)
  );
}

@Injectable()
export class DetectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async getAll(dto: ListDetectionsQueryDto): Promise<DetectionPage> {
    const skip = (dto.page - 1) * dto.pageSize;
    const take = dto.pageSize;
    const [items, total] = await Promise.all([
      this.prisma.detection.findMany({
        orderBy: [
          {
            capturedAt: 'desc',
          },
          {
            id: 'desc',
          },
        ],
        skip,
        take,
      }),
      this.prisma.detection.count(),
    ]);
    return {
      items,
      page: dto.page,
      pageSize: dto.pageSize,
      total,
    };
  }

  getOne(id: UUID): Promise<Detection | null> {
    return this.prisma.detection.findUnique({ where: { id } });
  }

  /** Returns null when the detection does not exist or has no image. */
  async getImageUrl(id: UUID): Promise<SignedImageUrl | null> {
    const detection = await this.prisma.detection.findUnique({
      where: { id },
      select: { imageKey: true },
    });
    if (!detection || detection.imageKey === null) return null;
    return this.storage.getSignedImageUrl(detection.imageKey);
  }

  async create(dto: CreateDetectionDto): Promise<CreateDetectionResult> {
    const capture = await this.prisma.capture.findUnique({
      where: { eventId: dto.eventId },
      select: { id: true },
    });
    try {
      const detection = await this.prisma.detection.create({
        data: {
          eventId: dto.eventId,
          deploymentId: dto.deploymentId,
          capturedAt: dto.capturedAt,
          classificationStatus: dto.classificationStatus,
          speciesLabel: dto.speciesLabel,
          confidence: dto.confidence,
          imageKey: dto.imageKey ?? null,
          modelVersion: dto.modelVersion,
          classifiedAt: dto.classifiedAt,
          captureId: capture?.id ?? null,
        },
      });
      return { detection, created: true };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await this.prisma.detection.findUnique({
          where: {
            eventId: dto.eventId,
          },
        });
        if (existing !== null && matchesExistingDetection(existing, dto)) {
          return { detection: existing, created: false };
        } else {
          throw new ConflictException();
        }
      } else if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new BadRequestException('Referenced deployment does not exist');
      }
      throw err;
    }
  }
}
