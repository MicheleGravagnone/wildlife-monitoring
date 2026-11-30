import { ServiceUnavailableException } from '@nestjs/common';
import type {
  HealthCheckResult,
  HealthCheckService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let controller: HealthController;
  const health = { check: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    controller = new HealthController(
      health as unknown as HealthCheckService,
      {} as PrismaHealthIndicator,
      {} as PrismaService,
    );
  });

  it('reports only component states when everything is up', async () => {
    const result: HealthCheckResult = {
      status: 'ok',
      info: { database: { status: 'up', responseTime: 12 } },
      error: {},
      details: { database: { status: 'up', responseTime: 12 } },
    };
    health.check.mockResolvedValue(result);

    await expect(controller.getHealth()).resolves.toStrictEqual({
      status: 'ok',
      details: { database: { status: 'up' } },
    });
  });

  it('returns 503 without exposing failure messages', async () => {
    const down = {
      status: 'down',
      message: "Can't reach database server at db:5432",
      code: 'P2010',
    };
    health.check.mockRejectedValue(
      new ServiceUnavailableException({
        status: 'error',
        info: {},
        error: { database: down },
        details: { database: down },
      }),
    );

    const error = await controller.getHealth().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toStrictEqual({
      status: 'error',
      details: { database: { status: 'down' } },
    });
  });

  it('fails instead of reporting healthy on an unexpected error', async () => {
    const unexpected = new Error('indicator crashed');
    health.check.mockRejectedValue(unexpected);

    await expect(controller.getHealth()).rejects.toBe(unexpected);
  });
});
