import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { DeadLetterData } from './dead-letter-parser.js';
import { DeadLettersService } from './dead-letters.service.js';

const data = { queue: 'q', fingerprint: 'f' } as DeadLetterData;

describe('DeadLettersService', () => {
  const deadLetter = { create: vi.fn(), findMany: vi.fn(), count: vi.fn() };
  const deployment = { findMany: vi.fn() };
  const service = new DeadLettersService({
    deadLetter,
    deployment,
  } as unknown as PrismaService);

  beforeEach(() => vi.resetAllMocks());

  it('reports a created row', async () => {
    deadLetter.create.mockResolvedValue({});
    await expect(service.store(data)).resolves.toEqual({ created: true });
  });

  it('treats a unique violation as an already stored duplicate', async () => {
    deadLetter.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(service.store(data)).resolves.toEqual({ created: false });
  });

  it('rethrows other errors so the consumer can requeue', async () => {
    deadLetter.create.mockRejectedValue(new Error('db down'));
    await expect(service.store(data)).rejects.toThrow('db down');
  });

  it('lists newest first with paging metadata', async () => {
    deadLetter.findMany.mockResolvedValue([]);
    deadLetter.count.mockResolvedValue(30);

    const result = await service.list({ page: 2, pageSize: 10 });

    expect(deadLetter.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ deadLetteredAt: 'desc' }, { id: 'desc' }],
        skip: 10,
        take: 10,
      }),
    );
    expect(result).toEqual({ items: [], page: 2, pageSize: 10, total: 30 });
  });

  it('resolves deviceId from the deployment and ignores unusable ids', async () => {
    const depId = '11111111-1111-4111-8111-111111111111';
    deadLetter.findMany.mockResolvedValue([
      { id: 'a', deploymentId: depId },
      { id: 'b', deploymentId: 'not-a-uuid' },
      { id: 'c', deploymentId: null },
    ]);
    deadLetter.count.mockResolvedValue(3);
    deployment.findMany.mockResolvedValue([
      { id: depId, sensor: { deviceId: 'esp32-cam-01' } },
    ]);

    const { items } = await service.list({ page: 1, pageSize: 10 });

    expect(deployment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [depId] } } }),
    );
    expect(items.map((i) => i.deviceId)).toEqual(['esp32-cam-01', null, null]);
    expect(items[0]).not.toHaveProperty('deploymentId');
  });
});
