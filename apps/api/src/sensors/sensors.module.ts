import { Module } from '@nestjs/common';
import { SensorsController } from './sensors.controller.js';
import { SensorsService } from './sensors.service.js';
import { SensorHealthController } from './sensor-health.controller.js';
import { SensorHealthService } from './sensor-health.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  // Health first: otherwise `/sensors/:id` would capture `/sensors/health`
  controllers: [SensorHealthController, SensorsController],
  providers: [SensorsService, SensorHealthService],
  exports: [SensorsService],
  imports: [PrismaModule, AuthModule],
})
export class SensorsModule {}
