import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

export enum ServiceEnvironment {
  Development = 'DEVELOPMENT',
  Staging = 'STAGING',
  Production = 'PRODUCTION',
}

export enum HealthStatus {
  Healthy = 'HEALTHY',
  Degraded = 'DEGRADED',
  Unhealthy = 'UNHEALTHY',
  Unknown = 'UNKNOWN',
}

@Entity('services')
// Name is unique per environment among services that are not deleted.
@Index('uq_services_env_active_name', ['environment', 'activeName'], {
  unique: true,
})
@Index(['healthStatus'])
// The scheduler's claim query: due, monitored, not deleted, lease free.
@Index(['monitoringEnabled', 'nextCheckAt'])
export class Service {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: ServiceEnvironment })
  environment: ServiceEnvironment;

  @Column({ type: 'varchar', length: 2048 })
  url: string;

  @Column({ type: 'enum', enum: HealthStatus, default: HealthStatus.Unknown })
  healthStatus: HealthStatus;

  @Column({ type: 'boolean', default: true })
  monitoringEnabled: boolean;

  @Column({ type: 'datetime', nullable: true })
  lastCheckedAt: Date | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  lastResponseTimeMs: number | null;

  // --- Monitoring engine state (Phase 4) ---------------------------------

  /** Failed checks in a row; reaching the failure threshold makes the service UNHEALTHY. */
  @Column({ type: 'smallint', unsigned: true, default: 0, select: false })
  consecutiveFailures: number;

  /** Successful checks in a row; reaching the recovery threshold ends UNHEALTHY. */
  @Column({ type: 'smallint', unsigned: true, default: 0, select: false })
  consecutiveSuccesses: number;

  /** When this service is next due. NULL = due now (new or just resumed). */
  @Column({ type: 'datetime', precision: 3, nullable: true, select: false })
  nextCheckAt: Date | null;

  /**
   * Lease: the instance currently checking this service and until when.
   * Prevents overlapping checks across ticks and across backend instances;
   * an expired lease (crashed instance) is simply claimed again.
   */
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  leaseOwner: string | null;

  @Column({ type: 'datetime', precision: 3, nullable: true, select: false })
  leaseUntil: Date | null;

  @Column({ type: 'int', nullable: true })
  createdById: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: User | null;

  /** MySQL-computed: equals `name` until the service is soft-deleted, then NULL. */
  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    select: false,
    insert: false,
    update: false,
    generatedType: 'STORED',
    asExpression: 'IF(`deleted_at` IS NULL, `name`, NULL)',
  })
  activeName: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;
}
