import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MonitoringModule } from '../monitoring/monitoring.module.js';
import { Service } from '../services/service.entity.js';
import { HealthCheck } from './health-check.entity.js';
import { HealthChecksController } from './health-checks.controller.js';
import { HealthChecksService } from './health-checks.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([HealthCheck, Service]), MonitoringModule],
  controllers: [HealthChecksController],
  providers: [HealthChecksService],
  exports: [HealthChecksService],
})
export class HealthChecksModule {}
