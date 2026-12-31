import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CAPTURES_RAW_DLQ,
  CAPTURES_RAW_QUEUE,
  DETECTIONS_CLASSIFIED_DLQ,
  DETECTIONS_CLASSIFIED_QUEUE,
} from '../rabbitmq/rabbitmq.constants.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { StorageService } from '../storage/storage.service.js';
import { PrometheusService } from './prometheus.service.js';

const HOUR = 3_600_000;

const QUEUES = [
  CAPTURES_RAW_QUEUE,
  DETECTIONS_CLASSIFIED_QUEUE,
  CAPTURES_RAW_DLQ,
  DETECTIONS_CLASSIFIED_DLQ,
];

const QUEUE_SELECTOR = `{queue=~"${QUEUES.join('|').replaceAll('.', '[.]')}"}`;

const INGEST_P95 =
  'histogram_quantile(0.95, sum by (le) (increase(' +
  'http_request_duration_seconds_bucket{method="POST",route="/api/v1/captures"}[24h])))';

export type QueueStatus = {
  name: string;
  messagesReady: number;
  consumers: number;
  prefetchCount: number | null;
};

type Status = 'up' | 'down';

/** A dependency that hangs counts as failed, so the page always gets an answer */
function within<T>(work: Promise<T>, ms = 3000): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const orNull = <T>(work: Promise<T>) => within(work).catch(() => null);

@Injectable()
export class PipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitmqService,
    private readonly storage: StorageService,
    private readonly prometheus: PrometheusService,
  ) {}

  async status(now = new Date()) {
    const [database, storageUp, bytes, queues, p95, hourly, latency, latest] =
      await Promise.all([
        orNull(this.prisma.$queryRaw`SELECT 1`),
        orNull(this.storage.checkAccess().then(() => true)),
        orNull(this.storage.getTotalBytes()),
        this.queues(),
        this.prometheus.query(INGEST_P95),
        orNull(this.hourlyClassified(now)),
        orNull(this.inferenceLatency(now)),
        orNull(
          this.prisma.detection.findFirst({
            orderBy: [{ classifiedAt: 'desc' }, { id: 'desc' }],
            select: { modelVersion: true },
          }),
        ),
      ]);
    const up = (ok: unknown): Status => (ok ? 'up' : 'down');
    return {
      generatedAt: now.toISOString(),
      components: {
        database: up(database),
        broker: up(this.rabbitmq.isConnected()),
        objectStorage: up(storageUp),
      },
      queues,
      hourlyClassified: hourly ?? Array.from({ length: 24 }, () => 0),
      inferenceLatency: latency ?? { p50: null, p95: null, samples: 0 },
      // Prometheus reports seconds
      ingestLatencyP95Ms: p95[0] ? Math.round(p95[0].value * 1000) : null,
      objectStorageBytes: bytes,
      modelVersion: latest?.modelVersion ?? null,
    };
  }

  /** A queue Prometheus has no figures for is left out, not reported as empty */
  private async queues(): Promise<QueueStatus[]> {
    const [ready, consumers] = await Promise.all([
      this.prometheus.query(
        `rabbitmq_detailed_queue_messages_ready${QUEUE_SELECTOR}`,
      ),
      this.prometheus.query(
        `rabbitmq_detailed_queue_consumers${QUEUE_SELECTOR}`,
      ),
    ]);
    return QUEUES.flatMap((name) => {
      const depth = ready.find((s) => s.metric.queue === name);
      const count = consumers.find((s) => s.metric.queue === name);
      if (!depth || !count) return [];
      return [
        {
          name,
          messagesReady: depth.value,
          consumers: count.value,
          prefetchCount: null,
        },
      ];
    });
  }

  /** Detections stored in each of the last 24 clock hours, oldest first */
  private async hourlyClassified(now: Date): Promise<number[]> {
    const start = new Date(
      Math.floor(now.getTime() / HOUR) * HOUR - 23 * HOUR,
    ).toISOString();
    const rows = await this.prisma.$queryRaw<
      { bucket: number; count: number }[]
    >`
      SELECT floor(EXTRACT(EPOCH FROM "createdAt" - ${start}::timestamptz) / 3600)::int AS bucket,
             COUNT(*)::int AS count
      FROM "Detection"
      WHERE "createdAt" >= ${start}::timestamptz
      GROUP BY 1`;
    const buckets = Array.from({ length: 24 }, () => 0);
    for (const { bucket, count } of rows) {
      if (bucket < 24) buckets[bucket] = count;
    }
    return buckets;
  }

  /** `classifiedAt - capturedAt` in seconds, over the last 24 hours */
  private async inferenceLatency(now: Date) {
    const since = new Date(now.getTime() - 24 * HOUR).toISOString();
    const [row] = await this.prisma.$queryRaw<
      { p50: number | null; p95: number | null; samples: number }[]
    >`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY seconds) AS p95,
             COUNT(*)::int AS samples
      FROM (
        SELECT EXTRACT(EPOCH FROM "classifiedAt" - "capturedAt")::float8 AS seconds
        FROM "Detection"
        WHERE "classifiedAt" >= ${since}::timestamptz
      ) AS recent`;
    return row!;
  }
}
