import { ConflictException, Injectable } from '@nestjs/common';
import type { Sensor } from '../generated/prisma/client.js';
import type { UUID } from 'node:crypto';
import type { CreateSensorDto } from './dto/create-sensor.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { pageWindow, type Page } from '../pagination.js';
import type { ListSensorsQueryDto } from './dto/list-sensors-query.dto.js';
import { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class SensorsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAll(query: ListSensorsQueryDto): Promise<Page<Sensor>> {
    const [items, total] = await Promise.all([
      this.prisma.sensor.findMany({
        // `id` breaks ties, so a record cannot repeat or vanish between pages
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageWindow(query),
      }),
      this.prisma.sensor.count(),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  getOne(id: UUID): Promise<Sensor | null> {
    return this.prisma.sensor.findUnique({ where: { id } });
  }

  async create(dto: CreateSensorDto): Promise<Sensor> {
    try {
      return await this.prisma.sensor.create({
        data: {
          deviceId: dto.deviceId,
          name: dto.name,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException();
      }

      throw err;
    }
  }
}
