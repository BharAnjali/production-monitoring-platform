import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Service } from '../services/service.entity.js';

export enum CheckResult {
  Up = 'UP',
  Degraded = 'DEGRADED',
  Down = 'DOWN',
}

@Entity('health_checks')
@Index(['serviceId', 'checkedAt']) // history and charts for one service
@Index(['checkedAt']) // retention cleanup and time-range analytics
export class HealthCheck {
  @PrimaryGeneratedColumn({ unsigned: true })
  id: number;

  @Column()
  serviceId: number;

  @ManyToOne(() => Service, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service: Service;

  @Column({ type: 'datetime', precision: 3 })
  checkedAt: Date;

  @Column({ type: 'enum', enum: CheckResult })
  result: CheckResult;

  @Column({ type: 'smallint', unsigned: true, nullable: true })
  statusCode: number | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  responseTimeMs: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  errorMessage: string | null;
}
