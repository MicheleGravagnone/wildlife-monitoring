import { Controller, Get, Query } from '@nestjs/common';
import { RequireSession } from '../auth/require-session.decorator.js';
import { listSensorHealthQuerySchema } from './dto/list-sensor-health-query.dto.js';
import type { ListSensorHealthQueryDto } from './dto/list-sensor-health-query.dto.js';
import { SensorHealthService } from './sensor-health.service.js';
import type { SensorHealthView } from './sensor-health-views.js';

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
}
