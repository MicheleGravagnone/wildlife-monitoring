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
  UseGuards,
  UseInterceptors,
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
import { RequireSession } from '../auth/require-session.decorator.js';
import { OptionalSessionGuard } from '../auth/optional-session.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { PerUserResponseInterceptor } from '../auth/per-user-response.interceptor.js';
import type { PublicUser } from '../auth/public-user.js';
import type {
  AuthenticatedDetection,
  PublicDetection,
} from './detection-views.js';

@Controller('detections')
export class DetectionsController {
  constructor(private readonly detectionsService: DetectionsService) {}

  @Get()
  @UseGuards(OptionalSessionGuard)
  @UseInterceptors(PerUserResponseInterceptor)
  getAll(
    @Query({ schema: listDetectionQuerySchema }) dto: ListDetectionsQueryDto,
    @CurrentUser() user?: PublicUser,
  ): Promise<
    DetectionPage<PublicDetection> | DetectionPage<AuthenticatedDetection>
  > {
    return user
      ? this.detectionsService.getAllAuthenticated(dto)
      : this.detectionsService.getAllPublic(dto);
  }

  @Get(':id')
  @UseGuards(OptionalSessionGuard)
  @UseInterceptors(PerUserResponseInterceptor)
  async getOne(
    @Param('id', { schema: z.uuid() }) id: UUID,
    @CurrentUser() user?: PublicUser,
  ): Promise<PublicDetection | AuthenticatedDetection> {
    const detection = user
      ? await this.detectionsService.getOneAuthenticated(id)
      : await this.detectionsService.getOnePublic(id);
    if (detection == null) {
      throw new NotFoundException();
    }
    return detection;
  }

  @Get(':id/image')
  @RequireSession()
  @UseInterceptors(PerUserResponseInterceptor)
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
