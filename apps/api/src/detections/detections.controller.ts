import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  NotFoundException,
  Param,
  Res,
  Req,
  Headers,
  HttpStatus,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { DetectionStreamService } from './detection-stream.service.js';
import {
  readSessionToken,
  type AuthenticatedRequest,
} from '../auth/authenticated-request.js';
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
  constructor(
    private readonly detectionsService: DetectionsService,
    private readonly stream: DetectionStreamService,
  ) {}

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

  // Declared before `:id`, which would otherwise take "stream" as an id
  @Get('stream')
  @RequireSession()
  async openStream(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Headers('last-event-id') lastEventId?: string,
  ): Promise<void> {
    // The guard has already accepted this token
    await this.stream.open(res, readSessionToken(req)!, lastEventId);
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
