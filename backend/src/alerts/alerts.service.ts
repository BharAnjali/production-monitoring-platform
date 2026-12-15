import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { Incident, IncidentStatus } from '../incidents/incident.entity.js';
import { Alert, AlertStatus } from './alert.entity.js';
import { ListAlertsQueryDto } from './dto/alert.dto.js';

type Actor = { id: number; ip?: string | null };

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(
    @InjectRepository(Alert) private readonly alerts: Repository<Alert>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
  ) {}

  async list(q: ListAlertsQueryDto) {
    const qb = this.alerts
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.incident', 'i')
      .leftJoin('i.service', 's')
      .addSelect(['s.id', 's.name', 's.environment'])
      .leftJoin('a.acknowledgedBy', 'u')
      .addSelect(['u.id', 'u.fullName'])
      .withDeleted();
    if (q.status) qb.where('a.status = :status', { status: q.status });
    qb.orderBy('a.createdAt', 'DESC').addOrderBy('a.id', 'DESC');
    const [rows, total] = await qb
      .offset((q.page - 1) * q.limit)
      .limit(q.limit)
      .getManyAndCount();
    return paginate(rows.map(toResponse), total, q);
  }

  async stats() {
    const rows: Array<{ status: AlertStatus; n: string }> = await this.alerts
      .createQueryBuilder('a')
      .select('a.status', 'status')
      .addSelect('COUNT(*)', 'n')
      .groupBy('a.status')
      .getRawMany();
    const byStatus = Object.fromEntries(
      Object.values(AlertStatus).map((s) => [s, 0]),
    ) as Record<AlertStatus, number>;
    for (const r of rows) byStatus[r.status] = Number(r.n);
    return { byStatus };
  }

  /**
   * Acknowledge = "I'm on it". Conditional UPDATE: if two people press it at
   * the same moment, exactly one wins and the other gets 409 with the name of
   * who acknowledged first. An OPEN incident moves to INVESTIGATING.
   */
  async acknowledge(id: number, actor: Actor) {
    await this.dataSource.transaction(async (manager) => {
      const res = await manager
        .getRepository(Alert)
        .update(
          { id, status: AlertStatus.Active },
          {
            status: AlertStatus.Acknowledged,
            acknowledgedAt: new Date(),
            acknowledgedById: actor.id,
          },
        );
      const alert = await manager
        .getRepository(Alert)
        .findOne({ where: { id }, relations: { acknowledgedBy: true } });
      if (!alert) throw new NotFoundException('Alert not found');
      if (!res.affected) {
        throw new ConflictException(
          alert.status === AlertStatus.Acknowledged
            ? `Already acknowledged by ${alert.acknowledgedBy?.fullName ?? 'someone else'}`
            : 'This alert is resolved',
        );
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: AuditAction.AlertAcknowledged,
          entityType: AuditEntity.Incident,
          entityId: alert.incidentId,
          metadata: { alertId: id },
          ipAddress: actor.ip,
        },
        manager,
      );
      const moved = await manager
        .getRepository(Incident)
        .update(
          { id: alert.incidentId, status: IncidentStatus.Open },
          { status: IncidentStatus.Investigating },
        );
      if (moved.affected) {
        await this.audit.record(
          {
            actorId: actor.id,
            action: AuditAction.IncidentStatusChanged,
            entityType: AuditEntity.Incident,
            entityId: alert.incidentId,
            metadata: {
              from: IncidentStatus.Open,
              to: IncidentStatus.Investigating,
              via: 'acknowledge',
            },
            ipAddress: actor.ip,
          },
          manager,
        );
      }
    });
    this.logger.log('Alert acknowledged', { alertId: id, actorId: actor.id });
    const alert = await this.alerts
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.incident', 'i')
      .leftJoin('i.service', 's')
      .addSelect(['s.id', 's.name', 's.environment'])
      .leftJoin('a.acknowledgedBy', 'u')
      .addSelect(['u.id', 'u.fullName'])
      .withDeleted()
      .where('a.id = :id', { id })
      .getOneOrFail();
    return toResponse(alert);
  }
}

function toResponse(a: Alert) {
  return {
    id: a.id,
    message: a.message,
    status: a.status,
    createdAt: a.createdAt,
    acknowledgedAt: a.acknowledgedAt,
    acknowledgedBy: a.acknowledgedBy
      ? { id: a.acknowledgedBy.id, fullName: a.acknowledgedBy.fullName }
      : null,
    resolvedAt: a.resolvedAt,
    incident: a.incident
      ? {
          id: a.incident.id,
          title: a.incident.title,
          severity: a.incident.severity,
          status: a.incident.status,
          service: a.incident.service
            ? {
                id: a.incident.service.id,
                name: a.incident.service.name,
                environment: a.incident.service.environment,
              }
            : null,
        }
      : null,
  };
}
