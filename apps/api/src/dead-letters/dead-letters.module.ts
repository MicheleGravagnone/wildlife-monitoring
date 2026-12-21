import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MetricsModule } from '../metrics/metrics.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RabbitmqModule } from '../rabbitmq/rabbitmq.module.js';
import { DeadLettersConsumer } from './dead-letters.consumer.js';
import { DeadLettersController } from './dead-letters.controller.js';
import { DeadLettersService } from './dead-letters.service.js';

@Module({
  imports: [PrismaModule, RabbitmqModule, AuthModule, MetricsModule],
  controllers: [DeadLettersController],
  providers: [DeadLettersService, DeadLettersConsumer],
})
export class DeadLettersModule {}
