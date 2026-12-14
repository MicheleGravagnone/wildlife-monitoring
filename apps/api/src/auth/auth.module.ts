import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { OptionalSessionGuard } from './optional-session.guard.js';
import { ServiceTokenGuard } from './service-token.guard.js';
import { SessionGuard } from './session.guard.js';

@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    ServiceTokenGuard,
    SessionGuard,
    OptionalSessionGuard,
  ],
  exports: [AuthService, ServiceTokenGuard, SessionGuard, OptionalSessionGuard],
})
export class AuthModule {}
