import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager, IsNull, Not } from 'typeorm';
import { Alert, AlertStatus } from '../alerts/alert.entity.js';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { isDuplicateEntryError } from '../common/db-errors.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { ProbeOutcome } from '../monitoring/health-rules.js';
import { HealthStatus, Service } from '../services/service.entity.js';
import { Incident, IncidentStatus, ResolutionType } from './incident.entity.js';
import { decideAutomation, severityFor } from './incident-rules.js';

export type CheckContext = {
  serviceId: number;
  previous: HealthStatus;
  next: HealthStatus;
  outcome: ProbeOutcome;
  checkedAt: Date;
  failureThreshold: number;
};

/**
 * Turns health transitions into incident lifecycle events. Runs INSIDE the
 * monitor's result transaction (same EntityManager), so a check result and
 * the incident it causes are committed together or not at all.
 * The actor is always the system (actorId = null).
 */
@Injectable()
export class IncidentAutomationService {
  private readonly logger = new Logger(IncidentAutomationService.name);
  private readonly autoResolve: boolean;

  constructor(
    private readonly audit: AuditLogsService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.autoResolve = config.get('INCIDENT_AUTO_RESOLVE', { infer: true });
  }

  async onCheckRecorded(
    manager: EntityManager,
    ctx: CheckContext,
  ): Promise<void> {
    const incidents = manager.getRepository(Incident);
    // At most one unresolved incident per service (enforced by uq_incidents_active_service).
    const active = await incidents.findOne({
      where: { serviceId: ctx.serviceId, status: Not(IncidentStatus.Resolved) },
      select: { id: true, status: true, recoveredAt: true },
    });

    const step = decideAutomation(
      ctx.previous,
      ctx.next,
      active,
      this.autoResolve,
    );
    switch (step.kind) {
      case 'none':
        return;
      case 'open':
        return this.open(manager, ctx);
      case 'failure-recurred':
        await incidents.update({ id: step.incidentId }, { recoveredAt: null });
        await this.log(manager, step.incidentId, AuditAction.FailureRecurred, {
          reason: reasonOf(ctx.outcome),
        });
        return;
      case 'record-recovery':
        await incidents.update(
          { id: step.incidentId, recoveredAt: IsNull() },
          { recoveredAt: ctx.checkedAt },
        );
        await this.log(manager, step.incidentId, AuditAction.RecoveryDetected, {
          status: ctx.next,
        });
        this.logger.log(
          'Service recovered; incident left for a person to resolve',
          { incidentId: step.incidentId },
        );
        return;
      case 'auto-resolve': {
        const res = await incidents.update(
          { id: step.incidentId, status: IncidentStatus.Open },
          {
            status: IncidentStatus.Resolved,
            recoveredAt: ctx.checkedAt,
            resolvedAt: ctx.checkedAt,
            resolutionType: ResolutionType.AutoRecovery,
            resolutionNote:
              'Resolved automatically: the service passed its recovery checks.',
          },
        );
        if (!res.affected) return; // someone changed it meanwhile
        await this.log(manager, step.incidentId, AuditAction.RecoveryDetected, {
          status: ctx.next,
        });
        await this.log(
          manager,
          step.incidentId,
          AuditAction.IncidentAutoResolved,
          {},
        );
        await this.resolveAlert(manager, step.incidentId, ctx.checkedAt);
        this.logger.log('Incident resolved automatically', {
          incidentId: step.incidentId,
        });
        return;
      }
    }
  }

  private async open(manager: EntityManager, ctx: CheckContext) {
    const service = await manager.getRepository(Service).findOneOrFail({
      where: { id: ctx.serviceId },
      select: { id: true, name: true, environment: true },
    });
    const reason = reasonOf(ctx.outcome);
    let incidentId: number;
    try {
      const { identifiers } = await manager.getRepository(Incident).insert({
        serviceId: service.id,
        title: `${service.name} is unhealthy`,
        description: `${ctx.failureThreshold} health checks in a row failed. Latest: ${reason}.`,
        severity: severityFor(service.environment),
      });
      incidentId = identifiers[0].id as number;
    } catch (error) {
      // uq_incidents_active_service: another writer opened it first. In
      // InnoDB only this statement is rolled back; the check result stands.
      if (isDuplicateEntryError(error)) return;
      throw error;
    }
    const { identifiers } = await manager.getRepository(Alert).insert({
      incidentId,
      message:
        `${service.name} (${service.environment.toLowerCase()}) is unhealthy: ${reason}`.slice(
          0,
          500,
        ),
    });
    await this.log(manager, incidentId, AuditAction.IncidentOpened, {
      serviceId: service.id,
      reason,
    });
    await this.log(manager, incidentId, AuditAction.AlertCreated, {
      alertId: identifiers[0].id as number,
    });
    this.logger.warn('Incident opened', {
      incidentId,
      serviceId: service.id,
      reason,
    });
  }

  private async resolveAlert(
    manager: EntityManager,
    incidentId: number,
    at: Date,
  ) {
    const res = await manager
      .getRepository(Alert)
      .update(
        { incidentId, resolvedAt: IsNull() },
        { status: AlertStatus.Resolved, resolvedAt: at },
      );
    if (res.affected)
      await this.log(manager, incidentId, AuditAction.AlertResolved, {});
  }

  private log(
    manager: EntityManager,
    incidentId: number,
    action: AuditAction,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        actorId: null,
        action,
        entityType: AuditEntity.Incident,
        entityId: incidentId,
        metadata,
      },
      manager,
    );
  }
}

function reasonOf(o: ProbeOutcome): string {
  if (o.error) return o.error;
  return o.statusCode != null ? `HTTP ${o.statusCode}` : 'no response';
}
