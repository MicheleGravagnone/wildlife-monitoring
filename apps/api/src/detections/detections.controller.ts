import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { DetectionsService } from './detections.service.js';
import type { DetectionPage } from './detections.service.js';
import type { Detection } from '../generated/prisma/client.js';
import type { UUID } from 'node:crypto';
import type { CreateDetectionDto } from './dto/create-detection.dto.js';
import { createDetectionSchema } from './dto/create-detection.dto.js';
import z from 'zod';
import { listDetectionQuerySchema } from './dto/list-detections-query.dto.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';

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

  @Post()
  create(
    @Body({ schema: createDetectionSchema }) dto: CreateDetectionDto,
  ): Promise<Detection> {
    return this.detectionsService.create(dto);
  }
}
