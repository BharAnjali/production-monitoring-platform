import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EnvironmentVariables } from '../config/env.validation.js';

const BATCH = 5000;
const JOB = 'retention';

/**
 * Keeps the high-volume tables small. Deletes in batches (short locks, no
 * huge undo logs). Incidents, notes, alerts and audit logs are never touched.
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RetentionService.name);
  private readonly retentionDays: number;
  private readonly enabled: boolean;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly scheduler: SchedulerRegistry,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.retentionDays = config.get('HEALTH_CHECK_RETENTION_DAYS', {
      infer: true,
    });
    this.enabled = config.get('MONITOR_ENABLED', { infer: true });
  }

  onApplicationBootstrap() {
    if (!this.enabled) return;
    const handle = setInterval(() => void this.safeRun(), 60 * 60 * 1000); // hourly
    this.scheduler.addInterval(JOB, handle);
    setTimeout(() => void this.safeRun(), 60_000).unref(); // and once shortly after start
  }

  private async safeRun() {
    try {
      await this.run();
    } catch (error) {
      this.logger.error('Retention run failed', {
        error: (error as Error).message,
      });
    }
  }

  async run(): Promise<{ healthChecks: number; refreshTokens: number }> {
    const healthChecks = await this.deleteInBatches(
      'DELETE FROM health_checks WHERE checked_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY LIMIT ?',
      [this.retentionDays],
    );
    // Expired or revoked more than a day ago: no longer needed even for reuse detection.
    const refreshTokens = await this.deleteInBatches(
      `DELETE FROM refresh_tokens
        WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 1 DAY
           OR revoked_at < UTC_TIMESTAMP() - INTERVAL 1 DAY
        LIMIT ?`,
      [],
    );
    if (healthChecks || refreshTokens) {
      this.logger.log('Retention cleanup', {
        healthChecks,
        refreshTokens,
        retentionDays: this.retentionDays,
      });
    }
    return { healthChecks, refreshTokens };
  }

  private async deleteInBatches(
    sql: string,
    params: unknown[],
  ): Promise<number> {
    let total = 0;
    for (;;) {
      const res: { affectedRows?: number } = await this.dataSource.query(sql, [
        ...params,
        BATCH,
      ]);
      const n = res.affectedRows ?? 0;
      total += n;
      if (n < BATCH) return total;
    }
  }
}
