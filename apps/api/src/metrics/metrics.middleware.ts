import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetricsService } from './metrics.service.js';

const NANOSECONDS_PER_SECOND = 1_000_000_000n;

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (req.originalUrl.split('?')[0] === '/metrics') {
      next();
      return;
    }

    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const elapsed = process.hrtime.bigint() - start;
      // req.route is the matched route template (not the URL), so ids in
      // paths do not explode label cardinality. On a 404 it is only this
      // middleware's own wildcard route, which is not a real endpoint.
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
