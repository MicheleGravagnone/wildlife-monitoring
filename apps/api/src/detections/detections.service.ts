import {
  ConflictException,
  UnprocessableEntityException,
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
import {
  buildDetectionOrderBy,
  buildDetectionWhere,
} from './detection-filters.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';
import {
  authenticatedDetectionSelect,
  publicDetectionSelect,
  toAuthenticatedDetection,
  toPublicDetection,
  type AuthenticatedDetection,
  type PublicDetection,
} from './detection-views.js';

export type DetectionPage<T> = {
  items: T[];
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

import { DetectionStreamService } from './detection-stream.service.js';

@Injectable()
export class DetectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly stream: DetectionStreamService,
  ) {}

  async getAllPublic(
    dto: ListDetectionsQueryDto,
  ): Promise<DetectionPage<PublicDetection>> {
    // One filter for both queries, so `total` cannot count hidden records
    const where = buildDetectionWhere(dto, false, await this.searchSpan(dto));
    return this.getPage(
      dto,
      buildDetectionOrderBy(dto.sort, false),
      (paging) =>
        this.prisma.detection.findMany({
          ...paging,
          where,
          select: publicDetectionSelect,
        }),
      () => this.prisma.detection.count({ where }),
      toPublicDetection,
    );
  }

  async getAllAuthenticated(
    dto: ListDetectionsQueryDto,
  ): Promise<DetectionPage<AuthenticatedDetection>> {
    const where = buildDetectionWhere(dto, true, await this.searchSpan(dto));
    return this.getPage(
      dto,
      buildDetectionOrderBy(dto.sort, true),
      (paging) =>
        this.prisma.detection.findMany({
          ...paging,
          where,
          select: authenticatedDetectionSelect,
        }),
      () => this.prisma.detection.count({ where }),
      toAuthenticatedDetection,
    );
  }

  /** Returns null when the detection is missing or not IDENTIFIED */
  async getOnePublic(id: UUID): Promise<PublicDetection | null> {
    const record = await this.prisma.detection.findUnique({
      where: { id, classificationStatus: 'IDENTIFIED' },
      select: publicDetectionSelect,
    });
    return record && toPublicDetection(record);
  }

  async getOneAuthenticated(id: UUID): Promise<AuthenticatedDetection | null> {
    const record = await this.prisma.detection.findUnique({
      where: { id },
      select: authenticatedDetectionSelect,
    });
    return record && toAuthenticatedDetection(record);
  }

  /**
   * The span a `timeOfDay` filter has to cover. Without `from` or `to` it falls
   * back to the stored detections, so the number of ranges follows the data
   */
  private async searchSpan(
    dto: ListDetectionsQueryDto,
  ): Promise<{ from: Date; to: Date } | undefined> {
    if (!dto.timeOfDay) return undefined;
    if (dto.from && dto.to) return { from: dto.from, to: dto.to };
    const { _min, _max } = await this.prisma.detection.aggregate({
      _min: { capturedAt: true },
      _max: { capturedAt: true },
    });
    // `to` is exclusive, so step past the newest row. No rows gives an empty span
    const stored = {
      from: _min.capturedAt ?? new Date(0),
      to: _max.capturedAt
        ? new Date(_max.capturedAt.getTime() + 1)
        : new Date(0),
    };
    return { from: dto.from ?? stored.from, to: dto.to ?? stored.to };
  }

  private async getPage<Row, View>(
    { page, pageSize }: ListDetectionsQueryDto,
    orderBy: Prisma.DetectionOrderByWithRelationInput[],
    findMany: (paging: {
      orderBy: Prisma.DetectionOrderByWithRelationInput[];
      skip: number;
      take: number;
    }) => Promise<Row[]>,
    count: () => Promise<number>,
    toView: (row: Row) => View,
  ): Promise<DetectionPage<View>> {
    const [rows, total] = await Promise.all([
      findMany({
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      count(),
    ]);
    return { items: rows.map((row) => toView(row)), page, pageSize, total };
  }

  /** Returns null when the detection does not exist or has no image */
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
    // An unknown deployment is left to the foreign key below, which answers 400
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: dto.deploymentId },
      select: { installedAt: true },
    });
    if (
      deployment &&
      Date.parse(dto.capturedAt) < deployment.installedAt.getTime()
    ) {
      throw new UnprocessableEntityException(
        'Capture time precedes the deployment installation',
      );
    }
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
      // Not awaited: the caller shouldn't wait for the live clients
      void this.stream.publish(detection.id);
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
