import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';
import { PerUserResponseInterceptor } from '../auth/per-user-response.interceptor.js';
import { RequireSession } from '../auth/require-session.decorator.js';
import {
  DeadLettersService,
  type DeadLetterPage,
} from './dead-letters.service.js';
import {
  listDeadLettersQuerySchema,
  type ListDeadLettersQueryDto,
} from './dto/list-dead-letters-query.dto.js';

@Controller('system/dead-letters')
export class DeadLettersController {
  constructor(private readonly service: DeadLettersService) {}

  @Get()
  @RequireSession()
  @UseInterceptors(PerUserResponseInterceptor)
  list(
    @Query({ schema: listDeadLettersQuerySchema }) dto: ListDeadLettersQueryDto,
  ): Promise<DeadLetterPage> {
    return this.service.list(dto);
  }
}
