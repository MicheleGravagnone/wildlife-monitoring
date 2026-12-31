import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetricsService } from './metrics.service.js';

const NANOSECONDS_PER_SECOND = 1_000_000_000n;

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    // A stream stays open for hours, which would distort request latency
    const url = req.originalUrl.split('?')[0]!;
    if (url === '/metrics' || url.endsWith('/detections/stream')) {
      next();
      return;
    }

    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const elapsed = process.hrtime.bigint() - start;
      // req.route is the route template, not the URL, so ids do not explode label cardinality
      const path: string | undefined = req.route?.path;
      const route = path && !path.includes('*') ? path : 'unmatched';
      this.metrics.recordHttpRequest(
        req.method,
        route,
        res.statusCode,
        Number(elapsed) / Number(NANOSECONDS_PER_SECOND),
      );
    });
    next();
  }
}
