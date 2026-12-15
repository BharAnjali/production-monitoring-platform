import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  DataSource,
  EntityManager,
  IsNull,
  Repository,
} from 'typeorm';
import { Alert, AlertStatus } from '../alerts/alert.entity.js';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { paginate } from '../common/dto/pagination.dto.js';
import {
  CreateNoteDto,
  ListIncidentsQueryDto,
  ResolveIncidentDto,
  UpdateIncidentDto,
} from './dto/incident.dto.js';
import { IncidentNote } from './incident-note.entity.js';
import { MANUAL_TRANSITIONS } from './incident-rules.js';
import {
  Incident,
  IncidentSeverity,
  IncidentStatus,
  ResolutionType,
} from './incident.entity.js';

type Actor = { id: number; ip?: string | null };

@Injectable()
export class IncidentsService {
  private readonly logger = new Logger(IncidentsService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentNote)
    private readonly notes: Repository<IncidentNote>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
  ) {}

  private baseQuery() {
    return this.incidents
      .createQueryBuilder('i')
      .leftJoin('i.service', 's')
      .addSelect([
        's.id',
        's.name',
        's.environment',
        's.healthStatus',
        's.deletedAt',
      ])
      .leftJoin('i.resolvedBy', 'rb')
      .addSelect(['rb.id', 'rb.fullName'])
      .withDeleted(); // incidents of deleted services stay visible
  }

  async list(q: ListIncidentsQueryDto) {
    const qb = this.baseQuery();
    if (q.status === 'ACTIVE')
      qb.andWhere('i.status <> :resolved', {
        resolved: IncidentStatus.Resolved,
      });
    else if (q.status) qb.andWhere('i.status = :status', { status: q.status });
    if (q.severity)
      qb.andWhere('i.severity = :severity', { severity: q.severity });
    if (q.serviceId)
      qb.andWhere('i.serviceId = :serviceId', { serviceId: q.serviceId });
    if (q.search) {
      const s = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w.where('i.title LIKE :s', { s }).orWhere('s.name LIKE :s', { s }),
        ),
      );
    }
    qb.orderBy('i.createdAt', 'DESC').addOrderBy('i.id', 'DESC');
    // offset/limit: all joins are many-to-one or one-to-one, rows never multiply.
    const [rows, total] = await qb
      .offset((q.page - 1) * q.limit)
      .limit(q.limit)
      .getManyAndCount();
    const alerts = await this.alertsFor(rows.map((r) => r.id));
    return paginate(
      rows.map((r) => toResponse(r, alerts.get(r.id) ?? null)),
      total,
      q,
    );
  }

  /** Real counts for the status tabs and the navigation badge. */
  async stats() {
    const rows: Array<{
      status: IncidentStatus;
      severity: IncidentSeverity;
      n: string;
    }> = await this.incidents
      .createQueryBuilder('i')
      .select('i.status', 'status')
      .addSelect('i.severity', 'severity')
      .addSelect('COUNT(*)', 'n')
      .groupBy('i.status')
      .addGroupBy('i.severity')
      .getRawMany();
    const byStatus = Object.fromEntries(
      Object.values(IncidentStatus).map((s) => [s, 0]),
    ) as Record<IncidentStatus, number>;
    const activeBySeverity = Object.fromEntries(
      Object.values(IncidentSeverity).map((s) => [s, 0]),
    ) as Record<IncidentSeverity, number>;
    for (const r of rows) {
      byStatus[r.status] += Number(r.n);
      if (r.status !== IncidentStatus.Resolved)
        activeBySeverity[r.severity] += Number(r.n);
    }
    return {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      active: byStatus.OPEN + byStatus.INVESTIGATING,
      byStatus,
      activeBySeverity,
    };
  }

  async get(id: number) {
    const row = await this.baseQuery().where('i.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException('Incident not found');
    const alerts = await this.alertsFor([id]);
    return toResponse(row, alerts.get(id) ?? null);
  }

  async update(id: number, dto: UpdateIncidentDto, actor: Actor) {
    if (dto.status === undefined && dto.severity === undefined) {
      throw new BadRequestException('Send a status or a severity to change');
    }
    await this.dataSource.transaction(async (manager) => {
      const current = await this.lockIncident(manager, id);
      if (current.status === IncidentStatus.Resolved) {
        throw new ConflictException(
          'This incident is resolved and can no longer change',
        );
      }
      if (dto.status && dto.status !== current.status) {
        if (!MANUAL_TRANSITIONS[current.status].includes(dto.status)) {
          throw new ConflictException(
            `Cannot move an incident from ${current.status} to ${dto.status}`,
          );
        }
        await manager
          .getRepository(Incident)
          .update({ id }, { status: dto.status });
        await this.log(manager, actor, id, AuditAction.IncidentStatusChanged, {
          from: current.status,
          to: dto.status,
        });
      }
      if (dto.severity && dto.severity !== current.severity) {
        await manager
          .getRepository(Incident)
          .update({ id }, { severity: dto.severity });
        await this.log(
          manager,
          actor,
          id,
          AuditAction.IncidentSeverityChanged,
          { from: current.severity, to: dto.severity },
        );
      }
    });
    this.logger.log('Incident updated', {
      incidentId: id,
      actorId: actor.id,
      status: dto.status,
      severity: dto.severity,
    });
    return this.get(id);
  }

  /** Manual resolution: needs a note; keeps every investigation note. */
  async resolve(id: number, dto: ResolveIncidentDto, actor: Actor) {
    await this.dataSource.transaction(async (manager) => {
      const current = await this.lockIncident(manager, id);
      if (current.status === IncidentStatus.Resolved) {
        throw new ConflictException('This incident is already resolved');
      }
      const now = new Date();
      await manager.getRepository(Incident).update(
        { id },
        {
          status: IncidentStatus.Resolved,
          resolvedAt: now,
          resolvedById: actor.id,
          resolutionType: ResolutionType.Manual,
          resolutionNote: dto.resolutionNote,
        },
      );
      await this.log(manager, actor, id, AuditAction.IncidentResolved, {
        note: dto.resolutionNote,
        serviceRecovered: current.recoveredAt !== null,
      });
      const alert = await manager
        .getRepository(Alert)
        .update(
          { incidentId: id, resolvedAt: IsNull() },
          { status: AlertStatus.Resolved, resolvedAt: now },
        );
      if (alert.affected)
        await this.log(manager, actor, id, AuditAction.AlertResolved, {});
    });
    this.logger.log('Incident resolved', { incidentId: id, actorId: actor.id });
    return this.get(id);
  }

  async addNote(id: number, dto: CreateNoteDto, actor: Actor) {
    const noteId = await this.dataSource.transaction(async (manager) => {
      await this.lockIncident(manager, id); // 404 for unknown incidents; notes allowed after resolution too
      const { identifiers } = await manager
        .getRepository(IncidentNote)
        .insert({ incidentId: id, authorId: actor.id, body: dto.body });
      const nid = identifiers[0].id as number;
      await this.log(manager, actor, id, AuditAction.NoteAdded, {
        noteId: nid,
      });
      return nid;
    });
    const note = await this.notes.findOneOrFail({
      where: { id: noteId },
      relations: { author: true },
    });
    return noteToResponse(note);
  }

  /**
   * The incident's story, oldest first: lifecycle events from audit_logs
   * (system and people) merged with investigation notes.
   */
  async timeline(id: number) {
    if (!(await this.incidents.existsBy({ id })))
      throw new NotFoundException('Incident not found');
    const events: Array<Record<string, unknown>> = await this.dataSource.query(
      `SELECT l.id, l.action, l.metadata, l.created_at, u.id AS actor_id, u.full_name AS actor_name
         FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
        WHERE l.entity_type = ? AND l.entity_id = ? AND l.action <> ?
        ORDER BY l.created_at, l.id`,
      [AuditEntity.Incident, id, AuditAction.NoteAdded], // notes come from incident_notes, with their text
    );
    const notes = await this.notes.find({
      where: { incidentId: id },
      relations: { author: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const items = [
      ...events.map((e) => ({
        kind: 'event' as const,
        id: `e${String(e.id)}`,
        at: new Date(e.created_at as string),
        action: e.action as string,
        actor: e.actor_id
          ? { id: Number(e.actor_id), fullName: String(e.actor_name) }
          : null,
        metadata:
          typeof e.metadata === 'string'
            ? (JSON.parse(e.metadata) as unknown)
            : e.metadata,
      })),
      ...notes.map((n) => ({
        ...noteToResponse(n),
        kind: 'note' as const,
        id: `n${n.id}`, // timeline key; the note's own id stays in noteId
        noteId: n.id,
        at: n.createdAt,
      })),
    ];
    items.sort((a, b) => a.at.getTime() - b.at.getTime());
    return items;
  }

  private async lockIncident(manager: EntityManager, id: number) {
    const row = await manager
      .getRepository(Incident)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!row) throw new NotFoundException('Incident not found');
    return row;
  }

  private async alertsFor(ids: number[]) {
    const map = new Map<number, Alert>();
    if (!ids.length) return map;
    const rows = await this.dataSource.getRepository(Alert).find({
      where: ids.map((incidentId) => ({ incidentId })),
      relations: { acknowledgedBy: true },
    });
    for (const a of rows) map.set(a.incidentId, a);
    return map;
  }

  private log(
    manager: EntityManager,
    actor: Actor,
    incidentId: number,
    action: AuditAction,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        actorId: actor.id,
        action,
        entityType: AuditEntity.Incident,
        entityId: incidentId,
        metadata,
        ipAddress: actor.ip,
      },
      manager,
    );
  }
}

export function toResponse(i: Incident, alert: Alert | null) {
  const end = i.resolvedAt ?? new Date();
  return {
    id: i.id,
    title: i.title,
    description: i.description,
    severity: i.severity,
    status: i.status,
    service: i.service
      ? {
          id: i.service.id,
          name: i.service.name,
          environment: i.service.environment,
          healthStatus: i.service.healthStatus,
          deleted: i.service.deletedAt != null,
        }
      : null,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
    recoveredAt: i.recoveredAt,
    resolvedAt: i.resolvedAt,
    resolutionType: i.resolutionType,
    resolutionNote: i.resolutionNote,
    resolvedBy: i.resolvedBy
      ? { id: i.resolvedBy.id, fullName: i.resolvedBy.fullName }
      : null,
    durationSeconds: Math.max(
      0,
      Math.round((end.getTime() - i.createdAt.getTime()) / 1000),
    ),
    alert: alert
      ? {
          id: alert.id,
          status: alert.status,
          acknowledgedAt: alert.acknowledgedAt,
          acknowledgedBy: alert.acknowledgedBy
            ? {
                id: alert.acknowledgedBy.id,
                fullName: alert.acknowledgedBy.fullName,
              }
            : null,
        }
      : null,
  };
}

function noteToResponse(n: IncidentNote) {
  return {
    id: n.id,
    body: n.body,
    author: n.author ? { id: n.author.id, fullName: n.author.fullName } : null,
    createdAt: n.createdAt,
  };
}
