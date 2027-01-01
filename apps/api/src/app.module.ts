import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import { SensorsModule } from './sensors/sensors.module.js';
import { DeploymentsModule } from './deployments/deployments.module.js';
import { DetectionsModule } from './detections/detections.module.js';
import { HealthModule } from './health/health.module.js';
import { RabbitmqModule } from './rabbitmq/rabbitmq.module.js';
import { StorageModule } from './storage/storage.module.js';
import { CapturesModule } from './captures/captures.module.js';
import { DeadLettersModule } from './dead-letters/dead-letters.module.js';
import { MetricsModule } from './metrics/metrics.module.js';
import { StatsModule } from './stats/stats.module.js';
import { PipelineModule } from './pipeline/pipeline.module.js';
import { HeartbeatsModule } from './heartbeats/heartbeats.module.js';

@Module({
  imports: [
    // Only routes that use ThrottlerGuard are limited
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    AuthModule,
    SensorsModule,
    DeploymentsModule,
    DetectionsModule,
    HealthModule,
    RabbitmqModule,
    StorageModule,
    CapturesModule,
    MetricsModule,
    DeadLettersModule,
    StatsModule,
    PipelineModule,
    HeartbeatsModule,
  ],
})
export class AppModule {}
