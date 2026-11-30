import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  PrismaHealthIndicator,
  type HealthCheckResult,
} from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service.js';

export type ComponentStatus = 'up' | 'down';

export interface PublicHealth {
  status: HealthCheckResult['status'];
  details: Record<string, { status: ComponentStatus }>;
}

export function toPublicHealth(result: HealthCheckResult): PublicHealth {
  return {
    status: result.status,
    details: Object.fromEntries(
      Object.entries(result.details).map(([name, { status }]) => [
        name,
        { status: status as ComponentStatus },
      ]),
    ),
  };
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @HealthCheck()
  async getHealth(): Promise<PublicHealth> {
    try {
      const result = await this.health.check([
        () => this.prismaIndicator.pingCheck('database', this.prisma),
      ]);
      return toPublicHealth(result);
    } catch (err) {
      if (err instanceof ServiceUnavailableException) {
        throw new ServiceUnavailableException(
          toPublicHealth(err.getResponse() as HealthCheckResult),
        );
      }
      throw err;
    }
  }
}
