import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DeploymentsService } from './deployments.service.js';
import {
  deployment,
  deploymentInput,
  recordId,
} from '../../test/support/fixtures.js';

describe('DeploymentsService', () => {
  const delegate = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  };
  let service: DeploymentsService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new DeploymentsService({
      deployment: delegate,
    } as unknown as PrismaService);
  });

  it('returns the requested page and the total', async () => {
    delegate.findMany.mockResolvedValue([deployment]);
    delegate.count.mockResolvedValue(21);
    await expect(
      service.getAll({ page: 3, pageSize: 10, sensorId: recordId }),
    ).resolves.toEqual({
      items: [deployment],
      page: 3,
      pageSize: 10,
      total: 21,
    });
    expect(delegate.findMany).toHaveBeenCalledWith({
      where: { sensorId: recordId },
      orderBy: [{ installedAt: 'desc' }, { id: 'desc' }],
      skip: 20,
      take: 10,
    });
    expect(delegate.count).toHaveBeenCalledWith({
      where: { sensorId: recordId },
    });
  });

  it('looks up the requested ID and preserves a missing result', async () => {
    delegate.findUnique.mockResolvedValue(null);
    await expect(service.getOne(recordId)).resolves.toBeNull();
    expect(delegate.findUnique).toHaveBeenCalledWith({
      where: { id: recordId },
    });
  });

  it('returns the persisted record including database-generated fields', async () => {
    delegate.create.mockResolvedValue(deployment);
    await expect(service.create(deploymentInput)).resolves.toEqual(deployment);
    expect(delegate.create).toHaveBeenCalledWith({ data: deploymentInput });
  });

  it('translates unique constraint violations to HTTP conflicts', async () => {
    delegate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint violation', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );
    await expect(service.create(deploymentInput)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('translates a missing sensor to an unprocessable request', async () => {
    delegate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Foreign key violation', {
        code: 'P2003',
        clientVersion: '7.10.1',
      }),
    );
    await expect(service.create(deploymentInput)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('preserves other database errors', async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Database request failed',
      { code: 'P2010', clientVersion: '7.10.1' },
    );
    delegate.create.mockRejectedValue(error);
    await expect(service.create(deploymentInput)).rejects.toBe(error);
  });
});
