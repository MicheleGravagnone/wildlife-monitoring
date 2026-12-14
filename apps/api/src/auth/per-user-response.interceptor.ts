import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';

/**
 * For routes whose answer depends on the session cookie: no cache may store it.
 * The headers are set before the handler runs, so a 404 carries them too.
 */
@Injectable()
export class PerUserResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    // Appends, where setting the header would drop other Vary entries.
    response.vary('Cookie');
    response.setHeader('Cache-Control', 'private, no-store');
    return next.handle();
  }
}
