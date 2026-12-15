import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditAction, AuditEntity } from './audit-actions.js';
import { AuditLog } from './audit-log.entity.js';

export type AuditEntry = {
  actorId: number | null;
  action: AuditAction;
  entityType: AuditEntity;
  entityId?: number | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
};

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>,
  ) {}

  /**
   * Records an entry. Pass the transaction's EntityManager when the audited
   * change runs in a transaction, so both commit or roll back together.
   * Never put secrets (passwords, tokens) in metadata.
   */
  async record(entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(AuditLog) : this.logs;
    // save() accepts a JSON column typed as a plain object; reload: false skips the extra SELECT.
    await repo.save(
      repo.create({
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: entry.metadata ?? null,
        ipAddress: entry.ipAddress ?? null,
      }),
      { reload: false },
    );
  }
}
