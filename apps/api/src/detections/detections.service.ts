import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, type Detection } from '../generated/prisma/client.js';
import type { UUID } from 'node:crypto';
import type { CreateDetectionDto } from './dto/create-detection.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';

export type DetectionPage = {
  items: Detection[];
  page: number;
  pageSize: number;
  total: number;
};

@Injectable()
export class DetectionsService {
  constructor(private readonly prisma: PrismaService) {}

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

  async create(dto: CreateDetectionDto): Promise<Detection> {
    try {
      return await this.prisma.detection.create({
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
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException();
      }
      throw err;
    }
  }
}
