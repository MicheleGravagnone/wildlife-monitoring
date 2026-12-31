import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RabbitmqModule } from '../rabbitmq/rabbitmq.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { PipelineController } from './pipeline.controller.js';
import { PipelineService } from './pipeline.service.js';
import { PrometheusService } from './prometheus.service.js';

@Module({
  imports: [PrismaModule, RabbitmqModule, StorageModule, AuthModule],
  controllers: [PipelineController],
  providers: [PipelineService, PrometheusService],
})
export class PipelineModule {}
