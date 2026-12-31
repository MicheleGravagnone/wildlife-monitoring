import { Controller, Get, UseInterceptors } from '@nestjs/common';
import { PerUserResponseInterceptor } from '../auth/per-user-response.interceptor.js';
import { RequireSession } from '../auth/require-session.decorator.js';
import { PipelineService } from './pipeline.service.js';

@Controller('system/pipeline')
export class PipelineController {
  constructor(private readonly service: PipelineService) {}

  @Get()
  @RequireSession()
  @UseInterceptors(PerUserResponseInterceptor)
  status() {
    return this.service.status();
  }
}
