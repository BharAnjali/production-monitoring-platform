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
import { Incident } from '../incidents/incident.entity.js';
import { User } from '../users/user.entity.js';

export enum AlertStatus {
  Active = 'ACTIVE',
  Acknowledged = 'ACKNOWLEDGED',
  Resolved = 'RESOLVED',
}

@Entity('alerts')
@Index('uq_alerts_incident', ['incidentId'], { unique: true }) // one alert per incident
@Index(['status', 'createdAt'])
export class Alert {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  incidentId: number;

  @ManyToOne(() => Incident, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'incident_id' })
  incident: Incident;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  @Column({ type: 'enum', enum: AlertStatus, default: AlertStatus.Active })
  status: AlertStatus;

  @Column({ type: 'datetime', nullable: true })
  acknowledgedAt: Date | null;

  @Column({ type: 'int', nullable: true })
  acknowledgedById: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'acknowledged_by_id' })
  acknowledgedBy: User | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
