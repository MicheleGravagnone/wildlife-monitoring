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

/** HTTP configuration shared by the server and the end-to-end tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: DEFAULT_API_VERSION,
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.use(cookieParser());

  // Behind a reverse proxy, req.ip (the login rate limit key) comes from
  // X-Forwarded-For. Trust it only where a proxy is known to set it.
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (proxyHops > 0) {
    (app as NestExpressApplication).set('trust proxy', proxyHops);
  }
}
