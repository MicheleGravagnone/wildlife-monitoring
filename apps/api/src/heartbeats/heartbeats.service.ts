import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { PowerSource } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateHeartbeatDto } from './dto/create-heartbeat.dto.js';

const POWER_SOURCES = {
  battery: PowerSource.BATTERY,
  solar: PowerSource.SOLAR,
};

@Injectable()
export class HeartbeatsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateHeartbeatDto): Promise<void> {
    const { deviceId, powerSource, ...readings } = dto;
    const sensor = await this.prisma.sensor.findUnique({
      where: { deviceId },
      select: { id: true },
    });
    if (sensor == null) {
      throw new UnprocessableEntityException('Unknown deviceId');
    }
    await this.prisma.heartbeat.create({
      data: {
        ...readings,
        powerSource: POWER_SOURCES[powerSource],
        sensorId: sensor.id,
      },
    });
  }
}
