import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { UUID } from 'node:crypto';
import type { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import type { Deployment } from '../generated/prisma/client.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { pageWindow, type Page } from '../pagination.js';
import type { ListDeploymentsQueryDto } from './dto/list-deployments-query.dto.js';

@Injectable()
export class DeploymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAll(query: ListDeploymentsQueryDto): Promise<Page<Deployment>> {
    // One filter for both queries, so `total` matches the items. An undefined
    // `sensorId` means no filter
    const where = { sensorId: query.sensorId };
    const [items, total] = await Promise.all([
      this.prisma.deployment.findMany({
        where,
        orderBy: [{ installedAt: 'desc' }, { id: 'desc' }],
        ...pageWindow(query),
      }),
      this.prisma.deployment.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  getOne(id: UUID): Promise<Deployment | null> {
    return this.prisma.deployment.findUnique({ where: { id } });
  }

  async create(dto: CreateDeploymentDto): Promise<Deployment> {
    try {
      return await this.prisma.deployment.create({
        data: {
          sensorId: dto.sensorId,
          name: dto.name,
          parkName: dto.parkName,
          latitude: dto.latitude,
          longitude: dto.longitude,
          installedAt: dto.installedAt,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException();
      }
      // The only foreign key on a deployment is its sensor
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new UnprocessableEntityException(
          'Referenced sensor does not exist',
        );
      }
      throw err;
    }
  }
}
