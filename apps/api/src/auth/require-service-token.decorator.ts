import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { SERVICE_SCOPE_KEY, type ServiceScope } from './service-scope.js';
import { ServiceTokenGuard } from './service-token.guard.js';

// Requires `Authorization: Bearer <token>` with the token of the given scope
export const RequireServiceToken = (scope: ServiceScope) =>
  applyDecorators(
    SetMetadata(SERVICE_SCOPE_KEY, scope),
    UseGuards(ServiceTokenGuard),
    ApiBearerAuth(scope),
  );
