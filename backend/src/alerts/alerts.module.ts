import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Incident } from '../incidents/incident.entity.js';
import { Alert } from './alert.entity.js';
import { AlertsController } from './alerts.controller.js';
import { AlertsService } from './alerts.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Alert, Incident]), AuditLogsModule],
  controllers: [AlertsController],
  providers: [AlertsService],
})
export class AlertsModule {}
