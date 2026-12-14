import { Module } from '@nestjs/common';
import { ServiceTokenGuard } from './service-token.guard.js';

@Module({
  providers: [ServiceTokenGuard],
  exports: [ServiceTokenGuard],
})
export class AuthModule {}
