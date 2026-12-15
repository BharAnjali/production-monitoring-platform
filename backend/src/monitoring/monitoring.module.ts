import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthCheck } from '../health-checks/health-check.entity.js';
import { IncidentsModule } from '../incidents/incidents.module.js';
import { HttpProbe } from './http-probe.js';
import { MonitoringController } from './monitoring.controller.js';
import { MonitoringService } from './monitoring.service.js';
import { RetentionService } from './retention.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([HealthCheck]), IncidentsModule],
  controllers: [MonitoringController],
  providers: [MonitoringService, HttpProbe, RetentionService],
  exports: [MonitoringService, RetentionService, HttpProbe],
})
export class MonitoringModule {}
