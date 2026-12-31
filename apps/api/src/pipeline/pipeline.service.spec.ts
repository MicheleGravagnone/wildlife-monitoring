import { PrismaService } from '../prisma/prisma.service.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { StorageService } from '../storage/storage.service.js';
import { PipelineService } from './pipeline.service.js';
import { PrometheusService } from './prometheus.service.js';

describe('PipelineService', () => {
  const prisma = { $queryRaw: vi.fn(), detection: { findFirst: vi.fn() } };
  const rabbitmq = { isConnected: vi.fn() };
  const storage = { checkAccess: vi.fn(), getTotalBytes: vi.fn() };
  const prometheus = { query: vi.fn() };
  const service = new PipelineService(
    prisma as unknown as PrismaService,
    rabbitmq as unknown as RabbitmqService,
    storage as unknown as StorageService,
    prometheus as unknown as PrometheusService,
  );
  const now = new Date('2026-11-02T10:30:00.000Z');

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.$queryRaw.mockImplementation((sql: TemplateStringsArray) => {
      const text = sql.join('');
      if (text.includes('percentile_cont')) {
        return Promise.resolve([{ p50: 2, p95: 5, samples: 3 }]);
      }
      if (text.includes('bucket')) {
        return Promise.resolve([{ bucket: 23, count: 4 }]);
      }
      return Promise.resolve([{}]);
    });
    prisma.detection.findFirst.mockResolvedValue({ modelVersion: 'v1' });
    rabbitmq.isConnected.mockReturnValue(true);
    storage.checkAccess.mockResolvedValue(undefined);
    storage.getTotalBytes.mockResolvedValue(1024);
    prometheus.query.mockResolvedValue([]);
  });

  it('combines the database, storage and broker figures', async () => {
    const result = await service.status(now);

    expect(result).toMatchObject({
      components: { database: 'up', broker: 'up', objectStorage: 'up' },
      queues: [],
      inferenceLatency: { p50: 2, p95: 5, samples: 3 },
      ingestLatencyP95Ms: null,
      objectStorageBytes: 1024,
      modelVersion: 'v1',
    });
    expect(result.hourlyClassified).toHaveLength(24);
    expect(result.hourlyClassified[23]).toBe(4);
  });

  it('reports queues and upload latency from Prometheus', async () => {
    prometheus.query.mockImplementation((promql: string) => {
      const queue = { queue: 'captures.raw' };
      if (promql.startsWith('histogram_quantile')) {
        return Promise.resolve([{ metric: {}, value: 0.4216 }]);
      }
      const value = promql.includes('messages_ready') ? 7 : 2;
      return Promise.resolve([{ metric: queue, value }]);
    });

    const result = await service.status(now);

    expect(result.ingestLatencyP95Ms).toBe(422);
    expect(result.queues).toStrictEqual([
      {
        name: 'captures.raw',
        messagesReady: 7,
        consumers: 2,
        prefetchCount: null,
      },
    ]);
  });

  it('still answers when dependencies fail', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('db'));
    prisma.detection.findFirst.mockRejectedValue(new Error('db'));
    rabbitmq.isConnected.mockReturnValue(false);
    storage.checkAccess.mockRejectedValue(new Error('gcs'));
    storage.getTotalBytes.mockRejectedValue(new Error('gcs'));

    const result = await service.status(now);

    expect(result).toMatchObject({
      components: { database: 'down', broker: 'down', objectStorage: 'down' },
      inferenceLatency: { p50: null, p95: null, samples: 0 },
      objectStorageBytes: null,
      modelVersion: null,
    });
    expect(result.hourlyClassified).toHaveLength(24);
  });
});
