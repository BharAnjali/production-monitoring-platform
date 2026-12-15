import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { HealthChecksModule } from '../health-checks/health-checks.module.js';
import { Incident } from '../incidents/incident.entity.js';
import { Service } from './service.entity.js';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Service, Incident]),
    AuditLogsModule,
    HealthChecksModule,
  ],
  controllers: [ServicesController],
  providers: [ServicesService],
  exports: [ServicesService],
})
export class ServicesModule {}
