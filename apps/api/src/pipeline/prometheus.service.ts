import { Injectable, Logger } from '@nestjs/common';

export type Sample = { metric: Record<string, string>; value: number };

/**
 * Read-only queries against Prometheus. It is optional: without
 * `PROMETHEUS_URL`, or when it doesn't answer, a query returns no samples
 */
@Injectable()
export class PrometheusService {
  private readonly logger = new Logger(PrometheusService.name);

  async query(promql: string): Promise<Sample[]> {
    const base = process.env.PROMETHEUS_URL;
    if (!base) return [];
    try {
      const url = new URL('/api/v1/query', base);
      url.searchParams.set('query', promql);
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as {
        data: {
          result: { metric: Sample['metric']; value: [number, string] }[];
        };
      };
      // Values arrive as strings, and "NaN" means there was nothing to compute
      return body.data.result
        .map(({ metric, value }) => ({ metric, value: Number(value[1]) }))
        .filter((sample) => Number.isFinite(sample.value));
    } catch (err) {
      this.logger.warn(`Prometheus query failed: ${String(err)}`);
      return [];
    }
  }
}
