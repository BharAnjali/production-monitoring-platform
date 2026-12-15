import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, Repository } from 'typeorm';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { isDuplicateEntryError } from '../common/db-errors.js';
import { paginate, Paginated } from '../common/dto/pagination.dto.js';
import { UrlSafetyService } from '../common/url-safety/url-safety.service.js';
import { HealthChecksService } from '../health-checks/health-checks.service.js';
import { Incident, IncidentStatus } from '../incidents/incident.entity.js';
import {
  CreateServiceDto,
  ListServicesQueryDto,
  ServiceResponseDto,
  ServiceStatsDto,
  UpdateServiceDto,
} from './dto/service.dto.js';
import { HealthStatus, Service, ServiceEnvironment } from './service.entity.js';

type Actor = { id: number; ip?: string | null };

const DUPLICATE_NAME =
  'A service with this name already exists in this environment';

@Injectable()
export class ServicesService {
  private readonly logger = new Logger(ServicesService.name);

  constructor(
    @InjectRepository(Service) private readonly services: Repository<Service>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly urlSafety: UrlSafetyService,
    private readonly audit: AuditLogsService,
    private readonly healthChecks: HealthChecksService,
  ) {}

  async list(q: ListServicesQueryDto): Promise<Paginated<ServiceResponseDto>> {
    const qb = this.services
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.createdBy', 'creator');
    if (q.search) {
      const s = `%${escapeLike(q.search)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('s.name LIKE :s', { s })
            .orWhere('s.url LIKE :s', { s })
            .orWhere('s.description LIKE :s', { s }),
        ),
      );
    }
    if (q.environment)
      qb.andWhere('s.environment = :env', { env: q.environment });
    if (q.healthStatus)
      qb.andWhere('s.healthStatus = :hs', { hs: q.healthStatus });
    if (q.monitoringEnabled !== undefined) {
      qb.andWhere('s.monitoringEnabled = :me', { me: q.monitoringEnabled });
    }

    if (q.sort === 'health') {
      // Problems first: UNHEALTHY, DEGRADED, UNKNOWN, HEALTHY.
      qb.orderBy(
        "FIELD(s.health_status, 'UNHEALTHY', 'DEGRADED', 'UNKNOWN', 'HEALTHY')",
        'ASC',
      ).addOrderBy('s.name', 'ASC');
    } else if (q.sort === 'name') {
      qb.orderBy('s.name', 'ASC');
    } else {
      qb.orderBy('s.updatedAt', 'DESC');
    }
    qb.addOrderBy('s.id', 'ASC'); // stable pages

    // offset/limit (not skip/take): the only join is many-to-one, so rows are
    // never multiplied, and TypeORM keeps the raw FIELD() ordering as written.
    const [rows, total] = await qb
      .offset((q.page - 1) * q.limit)
      .limit(q.limit)
      .getManyAndCount();
    const recent = await this.healthChecks.recentResults(rows.map((r) => r.id));
    return paginate(
      rows.map((r) =>
        Object.assign(ServiceResponseDto.from(r), {
          recentResults: recent.get(r.id) ?? [],
        }),
      ),
      total,
      q,
    );
  }

  /** Real counts for the filter tabs (soft-deleted services excluded automatically). */
  async stats(): Promise<ServiceStatsDto> {
    const rows: Array<{
      environment: ServiceEnvironment;
      health: HealthStatus;
      n: string;
    }> = await this.services
      .createQueryBuilder('s')
      .select('s.environment', 'environment')
      .addSelect('s.healthStatus', 'health')
      .addSelect('COUNT(*)', 'n')
      .groupBy('s.environment')
      .addGroupBy('s.healthStatus')
      .getRawMany();
    const byEnvironment = Object.fromEntries(
      Object.values(ServiceEnvironment).map((e) => [e, 0]),
    ) as Record<ServiceEnvironment, number>;
    const byHealth = Object.fromEntries(
      Object.values(HealthStatus).map((h) => [h, 0]),
    ) as Record<HealthStatus, number>;
    let total = 0;
    for (const r of rows) {
      const n = Number(r.n);
      byEnvironment[r.environment] += n;
      byHealth[r.health] += n;
      total += n;
    }
    return { total, byEnvironment, byHealth };
  }

  async get(id: number): Promise<ServiceResponseDto> {
    return ServiceResponseDto.from(await this.findOrFail(id));
  }

  async create(
    dto: CreateServiceDto,
    actor: Actor,
  ): Promise<ServiceResponseDto> {
    const { url } = await this.urlSafety.assertSafe(dto.url);
    try {
      const id = await this.dataSource.transaction(async (manager) => {
        const { identifiers } = await manager.getRepository(Service).insert({
          name: dto.name,
          description: dto.description ?? null,
          environment: dto.environment,
          url: url.toString(),
          monitoringEnabled: dto.monitoringEnabled ?? true,
          createdById: actor.id,
        });
        const newId = identifiers[0].id as number;
        await this.audit.record(
          {
            actorId: actor.id,
            action: AuditAction.ServiceCreated,
            entityType: AuditEntity.Service,
            entityId: newId,
            metadata: {
              name: dto.name,
              environment: dto.environment,
              url: url.toString(),
            },
            ipAddress: actor.ip,
          },
          manager,
        );
        return newId;
      });
      this.logger.log('Service created', { serviceId: id, actorId: actor.id });
      return this.get(id);
    } catch (error) {
      if (isDuplicateEntryError(error))
        throw new ConflictException(DUPLICATE_NAME);
      throw error;
    }
  }

  async update(
    id: number,
    dto: UpdateServiceDto,
    actor: Actor,
  ): Promise<ServiceResponseDto> {
    const current = await this.findOrFail(id);
    const changes: Partial<Service> = {};

    if (dto.name !== undefined && dto.name !== current.name)
      changes.name = dto.name;
    if (
      dto.description !== undefined &&
      dto.description !== current.description
    ) {
      changes.description = dto.description ?? null;
    }
    if (
      dto.environment !== undefined &&
      dto.environment !== current.environment
    ) {
      changes.environment = dto.environment;
    }
    if (dto.url !== undefined) {
      const { url } = await this.urlSafety.assertSafe(dto.url);
      if (url.toString() !== current.url) {
        changes.url = url.toString();
        // Old results described a different endpoint: start fresh.
        changes.healthStatus = HealthStatus.Unknown;
        changes.lastCheckedAt = null;
        changes.lastResponseTimeMs = null;
      }
    }
    if (
      dto.monitoringEnabled !== undefined &&
      dto.monitoringEnabled !== current.monitoringEnabled
    ) {
      changes.monitoringEnabled = dto.monitoringEnabled;
    }
    // Scheduler state, kept out of `changes` so the audit action is derived
    // from what the admin changed, not from engine bookkeeping.
    const scheduling: Record<string, unknown> = {};
    if (changes.url || changes.monitoringEnabled === true) {
      scheduling.nextCheckAt = null; // due now
      scheduling.consecutiveFailures = 0;
      scheduling.consecutiveSuccesses = 0;
    }
    if (Object.keys(changes).length === 0)
      return ServiceResponseDto.from(current);

    try {
      await this.dataSource.transaction(async (manager) => {
        const result = await manager
          .getRepository(Service)
          .update({ id }, { ...changes, ...scheduling });
        if (!result.affected) throw new NotFoundException('Service not found'); // deleted meanwhile
        const action =
          changes.monitoringEnabled !== undefined &&
          Object.keys(changes).length === 1
            ? changes.monitoringEnabled
              ? AuditAction.MonitoringResumed
              : AuditAction.MonitoringPaused
            : AuditAction.ServiceUpdated;
        await this.audit.record(
          {
            actorId: actor.id,
            action,
            entityType: AuditEntity.Service,
            entityId: id,
            metadata: { changed: describeChanges(current, changes) },
            ipAddress: actor.ip,
          },
          manager,
        );
      });
    } catch (error) {
      if (isDuplicateEntryError(error))
        throw new ConflictException(DUPLICATE_NAME);
      throw error;
    }
    this.logger.log('Service updated', {
      serviceId: id,
      actorId: actor.id,
      fields: Object.keys(changes),
    });
    return this.get(id);
  }

  /**
   * Soft delete: the row stays for incident history, disappears from lists,
   * and frees its name. Refused while an incident on it is still unresolved.
   */
  async remove(id: number, actor: Actor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const service = await manager
        .getRepository(Service)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!service) throw new NotFoundException('Service not found');

      // Locking read: must see the latest committed incidents on MySQL and on
      // TiDB (whose plain reads use the snapshot from transaction start).
      const openIncidents = await manager
        .getRepository(Incident)
        .createQueryBuilder('i')
        .setLock('pessimistic_write')
        .where('i.serviceId = :id AND i.status <> :resolved', {
          id,
          resolved: IncidentStatus.Resolved,
        })
        .getCount();
      if (openIncidents > 0) {
        throw new ConflictException(
          'Resolve the open incident on this service before deleting it',
        );
      }
      await manager.getRepository(Service).softDelete({ id });
      await this.audit.record(
        {
          actorId: actor.id,
          action: AuditAction.ServiceDeleted,
          entityType: AuditEntity.Service,
          entityId: id,
          metadata: { name: service.name, environment: service.environment },
          ipAddress: actor.ip,
        },
        manager,
      );
    });
    this.logger.log('Service deleted', { serviceId: id, actorId: actor.id });
  }

  private async findOrFail(id: number): Promise<Service> {
    const service = await this.services.findOne({
      where: { id },
      relations: { createdBy: true },
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }
}

function describeChanges(
  before: Service,
  changes: Partial<Service>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of [
    'name',
    'description',
    'environment',
    'url',
    'monitoringEnabled',
  ] as const) {
    if (key in changes) out[key] = { from: before[key], to: changes[key] };
  }
  return out;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
