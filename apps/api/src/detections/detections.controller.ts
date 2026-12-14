import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  NotFoundException,
  Param,
  Res,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { DetectionsService } from './detections.service.js';
import type { DetectionPage } from './detections.service.js';
import type { SignedImageUrl } from '../storage/storage.service.js';
import type { Detection } from '../generated/prisma/client.js';
import type { UUID } from 'node:crypto';
import type { CreateDetectionDto } from './dto/create-detection.dto.js';
import { createDetectionSchema } from './dto/create-detection.dto.js';
import z from 'zod';
import { listDetectionQuerySchema } from './dto/list-detections-query.dto.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';
import { RequireServiceToken } from '../auth/require-service-token.decorator.js';

@Controller('detections')
export class DetectionsController {
  constructor(private readonly detectionsService: DetectionsService) {}

  @Get()
  getAll(
    @Query({ schema: listDetectionQuerySchema }) dto: ListDetectionsQueryDto,
  ): Promise<DetectionPage> {
    return this.detectionsService.getAll(dto);
  }

  @Get(':id')
  async getOne(
    @Param('id', { schema: z.uuid() }) id: UUID,
  ): Promise<Detection> {
    const detection = await this.detectionsService.getOne(id);
    if (detection == null) {
      throw new NotFoundException();
    }
    return detection;
  }

  @Get(':id/image')
  async getImageUrl(
    @Param('id', { schema: z.uuid() }) id: UUID,
  ): Promise<SignedImageUrl> {
    const image = await this.detectionsService.getImageUrl(id);
    if (image === null) {
      throw new NotFoundException('Detection has no image');
    }
    return image;
  }

  @Post()
  @RequireServiceToken('ingestion')
  async create(
    @Body({ schema: createDetectionSchema }) dto: CreateDetectionDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Detection> {
    const { detection, created } = await this.detectionsService.create(dto);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return detection;
  }
}
