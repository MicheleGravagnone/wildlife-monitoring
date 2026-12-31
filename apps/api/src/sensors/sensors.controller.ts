import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Param,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { UUID } from 'node:crypto';
import type { Sensor } from '../generated/prisma/client.js';
import { SensorsService } from './sensors.service.js';
import type { CreateSensorDto } from './dto/create-sensor.dto.js';
import { createSensorSchema } from './dto/create-sensor.dto.js';
import { RequireServiceToken } from '../auth/require-service-token.decorator.js';
import { RequireSession } from '../auth/require-session.decorator.js';

import type { Page } from '../pagination.js';
import { listSensorsQuerySchema } from './dto/list-sensors-query.dto.js';
import type { ListSensorsQueryDto } from './dto/list-sensors-query.dto.js';

@Controller('sensors')
export class SensorsController {
  constructor(private readonly sensorService: SensorsService) {}

  @Get()
  @RequireSession()
  getAll(
    @Query({ schema: listSensorsQuerySchema }) dto: ListSensorsQueryDto,
  ): Promise<Page<Sensor>> {
    return this.sensorService.getAll(dto);
  }

  @Get(':id')
  @RequireSession()
  async getOne(@Param('id', { schema: z.uuid() }) id: UUID): Promise<Sensor> {
    const sensor = await this.sensorService.getOne(id);
    if (sensor == null) {
      throw new NotFoundException('Sensor not found');
    }
    return sensor;
  }

  @Post()
  @RequireServiceToken('provisioning')
  create(
    @Body({ schema: createSensorSchema }) dto: CreateSensorDto,
  ): Promise<Sensor> {
    return this.sensorService.create(dto);
  }
}
