import { Module } from '@nestjs/common';
import { DetectionsController } from './detections.controller.js';
import { DetectionsService } from './detections.service.js';
import { DetectionsConsumer } from './detections.consumer.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RabbitmqModule } from '../rabbitmq/rabbitmq.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  controllers: [DetectionsController],
  providers: [DetectionsService, DetectionsConsumer],
  imports: [PrismaModule, RabbitmqModule, StorageModule, AuthModule],
})
export class DetectionsModule {}
