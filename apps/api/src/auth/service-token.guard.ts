import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { config } from 'dotenv';
import type { Request } from 'express';
import { SERVICE_SCOPE_KEY, type ServiceScope } from './service-scope.js';

config({ path: ['.env', '../../.env'], quiet: true });

const TOKEN_VARIABLES: Record<ServiceScope, string> = {
  provisioning: 'PROVISIONING_TOKEN',
  ingestion: 'INGESTION_TOKEN',
};

const BEARER = /^Bearer (\S+)$/i;

const digest = (value: string) => createHash('sha256').update(value).digest();

function readTokenDigest(scope: ServiceScope): Buffer {
  const name = TOKEN_VARIABLES[scope];
  const token = process.env[name];
  // A token containing whitespace could never match the header
  if (!token || /\s/.test(token)) {
    throw new Error(`${name} is required and must not contain whitespace`);
  }
  return digest(token);
}

@Injectable()
export class ServiceTokenGuard implements CanActivate {
  private readonly digests: Record<ServiceScope, Buffer> = {
    provisioning: readTokenDigest('provisioning'),
    ingestion: readTokenDigest('ingestion'),
  };

  constructor(private readonly reflector: Reflector) {
    // One shared value would let either service use the other's routes.
    if (this.digests.provisioning.equals(this.digests.ingestion)) {
      throw new Error('PROVISIONING_TOKEN and INGESTION_TOKEN must differ');
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const scope = this.reflector.getAllAndOverride<ServiceScope | undefined>(
      SERVICE_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const { authorization } = context
      .switchToHttp()
      .getRequest<Request>().headers;
    const token = BEARER.exec(authorization ?? '')?.[1];
    if (
      !scope ||
      !token ||
      !timingSafeEqual(digest(token), this.digests[scope])
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
