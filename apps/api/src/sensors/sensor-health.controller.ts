import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import type { UUID } from 'node:crypto';
import { z } from 'zod';
import { RequireSession } from '../auth/require-session.decorator.js';
import { listSensorHealthQuerySchema } from './dto/list-sensor-health-query.dto.js';
import type { ListSensorHealthQueryDto } from './dto/list-sensor-health-query.dto.js';
import { SensorHealthService } from './sensor-health.service.js';
import type {
  SensorHealthDetailView,
  SensorHealthView,
} from './sensor-health-views.js';

@Controller('sensors')
export class SensorHealthController {
  constructor(private readonly sensorHealthService: SensorHealthService) {}

  @Get('health')
  @RequireSession()
  async list(
    @Query({ schema: listSensorHealthQuerySchema })
    query: ListSensorHealthQueryDto,
  ): Promise<{ items: SensorHealthView[] }> {
    return { items: await this.sensorHealthService.list(query.status) };
  }

  @Get(':id/health')
  @RequireSession()
  async getOne(
    @Param('id', { schema: z.uuid() }) id: UUID,
  ): Promise<SensorHealthDetailView> {
    const health = await this.sensorHealthService.getOne(id);
    if (health == null) {
      throw new NotFoundException('Sensor not found');
    }
    return health;
  }
}
