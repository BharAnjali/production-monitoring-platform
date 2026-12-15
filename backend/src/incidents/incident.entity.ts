import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Service } from '../services/service.entity.js';
import { User } from '../users/user.entity.js';

export enum IncidentSeverity {
  Low = 'LOW',
  Medium = 'MEDIUM',
  High = 'HIGH',
  Critical = 'CRITICAL',
}

export enum IncidentStatus {
  Open = 'OPEN',
  Investigating = 'INVESTIGATING',
  Resolved = 'RESOLVED',
}

export enum ResolutionType {
  Manual = 'MANUAL',
  AutoRecovery = 'AUTO_RECOVERY',
}

@Entity('incidents')
// At most one unresolved incident per service, enforced by MySQL.
@Index('uq_incidents_active_service', ['activeServiceId'], { unique: true })
@Index(['status', 'createdAt'])
@Index(['serviceId', 'createdAt'])
@Index(['createdAt'])
@Index(['severity'])
export class Incident {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  serviceId: number;

  // RESTRICT: required because service_id feeds a stored generated column,
  // and history must never lose its service.
  @ManyToOne(() => Service, { onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service: Service;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: IncidentSeverity })
  severity: IncidentSeverity;

  @Column({ type: 'enum', enum: IncidentStatus, default: IncidentStatus.Open })
  status: IncidentStatus;

  /** When monitoring saw the service healthy again (automatic). */
  @Column({ type: 'datetime', nullable: true })
  recoveredAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'enum', enum: ResolutionType, nullable: true })
  resolutionType: ResolutionType | null;

  @Column({ type: 'text', nullable: true })
  resolutionNote: string | null;

  @Column({ type: 'int', nullable: true })
  resolvedById: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'resolved_by_id' })
  resolvedBy: User | null;

  /** MySQL-computed: service_id while unresolved, NULL once resolved. */
  @Column({
    type: 'int',
    nullable: true,
    select: false,
    insert: false,
    update: false,
    generatedType: 'STORED',
    asExpression: "IF(`status` <> 'RESOLVED', `service_id`, NULL)",
  })
  activeServiceId: number | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
