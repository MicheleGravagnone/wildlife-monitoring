import { Module } from '@nestjs/common';
import { SensorsController } from './sensors.controller.js';
import { SensorsService } from './sensors.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  controllers: [SensorsController],
  providers: [SensorsService],
  exports: [SensorsService],
  imports: [PrismaModule, AuthModule],
})
export class SensorsModule {}
