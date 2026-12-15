import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Alert } from '../alerts/alert.entity.js';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Service } from '../services/service.entity.js';
import { IncidentAutomationService } from './incident-automation.service.js';
import { IncidentNote } from './incident-note.entity.js';
import { Incident } from './incident.entity.js';
import { IncidentsController } from './incidents.controller.js';
import { IncidentsService } from './incidents.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Incident, IncidentNote, Alert, Service]),
    AuditLogsModule,
  ],
  controllers: [IncidentsController],
  providers: [IncidentsService, IncidentAutomationService],
  exports: [IncidentAutomationService],
})
export class IncidentsModule {}
