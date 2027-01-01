import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RequireServiceToken } from '../auth/require-service-token.decorator.js';
import { createHeartbeatSchema } from './dto/create-heartbeat.dto.js';
import type { CreateHeartbeatDto } from './dto/create-heartbeat.dto.js';
import { HeartbeatsService } from './heartbeats.service.js';

@Controller('heartbeats')
export class HeartbeatsController {
  constructor(private readonly heartbeatsService: HeartbeatsService) {}

  @Post()
  @RequireServiceToken('ingestion')
  @HttpCode(HttpStatus.NO_CONTENT)
  create(
    @Body({ schema: createHeartbeatSchema }) dto: CreateHeartbeatDto,
  ): Promise<void> {
    return this.heartbeatsService.create(dto);
  }
}
