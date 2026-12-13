import { Module } from '@nestjs/common';
import { SensorsModule } from './sensors/sensors.module.js';
import { DeploymentsModule } from './deployments/deployments.module.js';
import { DetectionsModule } from './detections/detections.module.js';
import { HealthModule } from './health/health.module.js';
import { RabbitmqModule } from './rabbitmq/rabbitmq.module.js';
import { StorageModule } from './storage/storage.module.js';
import { CapturesModule } from './captures/captures.module.js';

@Module({
  imports: [
    SensorsModule,
    DeploymentsModule,
    DetectionsModule,
    HealthModule,
    RabbitmqModule,
    StorageModule,
    CapturesModule,
  ],
})
export class AppModule {}
