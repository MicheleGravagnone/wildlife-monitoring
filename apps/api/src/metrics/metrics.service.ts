import { Injectable } from '@nestjs/common';
import {
  Counter,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from '@prometheus-io/client';

const HTTP_LABELS = ['method', 'route', 'status_code'] as const;

@Injectable()
export class MetricsService {
  private readonly registry = new Registry();

  private readonly httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total number of HTTP requests',
    labelNames: HTTP_LABELS,
    registers: [this.registry],
  });

  private readonly httpRequestDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: HTTP_LABELS,
    registers: [this.registry],
  });

  private readonly deadLettersStoredTotal = new Counter({
    name: 'dead_letters_stored_total',
    help: 'Dead-lettered messages stored in the database',
    labelNames: ['queue', 'reason'] as const,
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number,
  ): void {
    const labels = { method, route, status_code: String(statusCode) };
    this.httpRequestsTotal.inc(labels);
    this.httpRequestDuration.observe(labels, durationSeconds);
  }

  recordDeadLetter(queue: string, reason: string): void {
    this.deadLettersStoredTotal.inc({ queue, reason });
  }

  async getMetrics(): Promise<{ contentType: string; body: string }> {
    return {
      contentType: this.registry.contentType,
      body: await this.registry.metrics(),
    };
  }
}
