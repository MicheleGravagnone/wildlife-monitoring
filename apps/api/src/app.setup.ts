import {
  StandardSchemaValidationPipe,
  VersioningType,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

/** Routes are served under /api/v<version>, e.g. /api/v1/sensors. */
export const API_PREFIX = 'api';
export const DEFAULT_API_VERSION = '1';

/** How many reverse proxies to trust. Unset or empty means none. */
export function readProxyHops(value = process.env.TRUST_PROXY_HOPS): number {
  if (!value) return 0;
  if (!/^\d+$/.test(value)) {
    throw new Error('TRUST_PROXY_HOPS must be a whole number, 0 or higher');
  }
  return Number(value);
}

/** HTTP configuration shared by the server and the end-to-end tests. */
export function configureApp(app: INestApplication): void {
  // /metrics stays at the root: it is for Prometheus, not API clients.
  app.setGlobalPrefix(API_PREFIX, { exclude: ['metrics'] });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: DEFAULT_API_VERSION,
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.use(cookieParser());

  // Behind a reverse proxy, req.ip (the login rate limit key) comes from
  // X-Forwarded-For. Trust it only where a proxy is known to set it.
  const proxyHops = readProxyHops();
  if (proxyHops > 0) {
    (app as NestExpressApplication).set('trust proxy', proxyHops);
  }
}
