import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RabbitmqModule } from '../rabbitmq/rabbitmq.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { CapturesController } from './captures.controller.js';
import { CapturesService } from './captures.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [PrismaModule, StorageModule, RabbitmqModule, AuthModule],
  controllers: [CapturesController],
  providers: [CapturesService],
})
export class CapturesModule {}
