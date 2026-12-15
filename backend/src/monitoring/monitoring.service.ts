import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { DataSource } from 'typeorm';
import type { EnvironmentVariables } from '../config/env.validation.js';
import {
  CheckResult,
  HealthCheck,
} from '../health-checks/health-check.entity.js';
import { IncidentAutomationService } from '../incidents/incident-automation.service.js';
import { HealthStatus } from '../services/service.entity.js';
import { classify, nextHealth, Thresholds } from './health-rules.js';
import { HttpProbe } from './http-probe.js';

type ClaimedService = {
  id: number;
  url: string;
  healthStatus: HealthStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
};

export type CheckRecord = {
  serviceId: number;
  result: CheckResult;
  statusCode: number | null;
  responseTimeMs: number | null;
  error: string | null;
  checkedAt: Date;
  previousStatus: HealthStatus;
  newStatus: HealthStatus;
  recorded: boolean;
};

export type RunSummary = {
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  claimed: number;
  recorded: number;
  failed: number;
};

const TICK_JOB = 'monitoring-tick';
/** Streaks older than this many intervals are treated as broken (see claim()). */
export const STALE_AFTER_INTERVALS = 3;

/**
 * The monitoring engine.
 *
 * Every tick it CLAIMS due services with one atomic UPDATE that writes a lease
 * (owner + expiry). A row with a live lease is invisible to other claims, so:
 * - two ticks in this process never check the same service at once;
 * - several backend instances can run side by side without duplicate checks;
 * - if an instance dies mid-check, its lease expires and another claims it.
 * Each result is written in a transaction that only succeeds while this
 * instance still holds the lease for the same URL.
 */
@Injectable()
export class MonitoringService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MonitoringService.name);
  readonly instanceId = `${hostname().slice(0, 40)}:${process.pid}:${randomBytes(3).toString('hex')}`;
  private readonly cfg: {
    enabled: boolean;
    tickMs: number;
    intervalSeconds: number;
    timeoutMs: number;
    concurrency: number;
    batchSize: number;
    thresholds: Thresholds;
  };
  private running: Promise<RunSummary> | null = null;
  private lastRun: RunSummary | null = null;
  private lastTickAt: Date | null = null;
  /** When this process started monitoring (the demo host sleeps when idle). */
  private readonly startedAt = new Date();
  private skippedTicks = 0;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly probe: HttpProbe,
    private readonly scheduler: SchedulerRegistry,
    private readonly incidents: IncidentAutomationService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.cfg = {
      enabled: config.get('MONITOR_ENABLED', { infer: true }),
      tickMs: config.get('MONITOR_TICK_SECONDS', { infer: true }) * 1000,
      intervalSeconds: config.get('MONITOR_INTERVAL_SECONDS', { infer: true }),
      timeoutMs: config.get('MONITOR_TIMEOUT_MS', { infer: true }),
      concurrency: config.get('MONITOR_CONCURRENCY', { infer: true }),
      batchSize: config.get('MONITOR_BATCH_SIZE', { infer: true }),
      thresholds: {
        degradedMs: config.get('MONITOR_DEGRADED_MS', { infer: true }),
        failureThreshold: config.get('MONITOR_FAILURE_THRESHOLD', {
          infer: true,
        }),
        recoveryThreshold: config.get('MONITOR_RECOVERY_THRESHOLD', {
          infer: true,
        }),
      },
    };
  }

  onApplicationBootstrap() {
    if (!this.cfg.enabled) {
      this.logger.log('Monitoring scheduler disabled (MONITOR_ENABLED=false)');
      return;
    }
    const handle = setInterval(() => void this.tick(), this.cfg.tickMs);
    this.scheduler.addInterval(TICK_JOB, handle);
    this.logger.log('Monitoring scheduler started', {
      instanceId: this.instanceId,
      tickSeconds: this.cfg.tickMs / 1000,
      intervalSeconds: this.cfg.intervalSeconds,
    });
  }

  async onApplicationShutdown() {
    if (this.scheduler.doesExist('interval', TICK_JOB))
      this.scheduler.deleteInterval(TICK_JOB);
    await this.running?.catch(() => undefined); // let in-flight checks finish writing
  }

  /** Scheduler entry point. Never overlaps itself; never throws. */
  private async tick(): Promise<void> {
    if (this.running) {
      this.skippedTicks++;
      return;
    }
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.error('Monitoring run failed', {
        error: (error as Error).message,
      });
    }
  }

  /** One full run: claim due services, check them, record results. */
  runOnce(): Promise<RunSummary> {
    this.running ??= this.doRun().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async doRun(): Promise<RunSummary> {
    const startedAt = new Date();
    const claimed = await this.claimDue();
    let recorded = 0;
    let failed = 0;

    await mapWithConcurrency(claimed, this.cfg.concurrency, async (svc) => {
      try {
        const rec = await this.checkAndRecord(svc);
        if (rec.recorded) recorded++;
      } catch (error) {
        // One service's failure must never stop the others.
        failed++;
        this.logger.error('Check failed unexpectedly', {
          serviceId: svc.id,
          error: (error as Error).message,
        });
        await this.releaseLease(svc.id).catch(() => undefined);
      }
    });

    const finishedAt = new Date();
    const run: RunSummary = {
      startedAt,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      claimed: claimed.length,
      recorded,
      failed,
    };
    this.lastTickAt = finishedAt;
    // Most ticks find nothing due; keep the last run that actually checked
    // something, so the status page stays informative.
    if (claimed.length > 0) {
      this.lastRun = run;
      this.logger.log('Monitoring run finished', { ...run });
    }
    return run;
  }

  /** Admin "check now": checks one service immediately, through the same lease. */
  async checkNow(serviceId: number): Promise<CheckRecord> {
    const claimed = await this.claim('id = ?', [serviceId], 1, {
      ignoreSchedule: true,
    });
    if (claimed.length === 0) {
      const exists: unknown[] = await this.dataSource.query(
        'SELECT id FROM services WHERE id = ? AND deleted_at IS NULL',
        [serviceId],
      );
      if (exists.length === 0) throw new NotFoundException('Service not found');
      throw new ConflictException(
        'A check for this service is already running',
      );
    }
    try {
      return await this.checkAndRecord(claimed[0]);
    } catch (error) {
      await this.releaseLease(serviceId).catch(() => undefined);
      throw error;
    }
  }

  status() {
    return {
      enabled: this.cfg.enabled,
      instanceId: this.instanceId,
      running: this.running !== null,
      skippedTicks: this.skippedTicks,
      config: {
        tickSeconds: this.cfg.tickMs / 1000,
        intervalSeconds: this.cfg.intervalSeconds,
        timeoutMs: this.cfg.timeoutMs,
        concurrency: this.cfg.concurrency,
        batchSize: this.cfg.batchSize,
        ...this.cfg.thresholds,
      },
      startedAt: this.startedAt,
      lastTickAt: this.lastTickAt,
      lastRun: this.lastRun,
    };
  }

  private claimDue(): Promise<ClaimedService[]> {
    return this.claim(
      'monitoring_enabled = 1 AND (next_check_at IS NULL OR next_check_at <= UTC_TIMESTAMP(3))',
      [],
      this.cfg.batchSize,
      { ignoreSchedule: false },
    );
  }

  /**
   * Atomically leases matching services to this instance and returns them.
   * Times use UTC_TIMESTAMP(), never NOW(): stored times are UTC, while NOW()
   * follows the session time zone.
   */
  private async claim(
    where: string,
    params: unknown[],
    limit: number,
    opts: { ignoreSchedule: boolean },
  ): Promise<ClaimedService[]> {
    // Long enough for a full batch at the configured concurrency, plus margin.
    const leaseSeconds =
      Math.ceil(limit / this.cfg.concurrency) *
        Math.ceil(this.cfg.timeoutMs / 1000) +
      30;
    await this.dataSource.query(
      `UPDATE services
          SET lease_owner = ?, lease_until = UTC_TIMESTAMP(3) + INTERVAL ? SECOND
        WHERE deleted_at IS NULL
          AND (lease_until IS NULL OR lease_until < UTC_TIMESTAMP(3))
          AND ${where}
        ORDER BY ${opts.ignoreSchedule ? 'id' : 'next_check_at IS NOT NULL, next_check_at'}
        LIMIT ?`,
      [this.instanceId, leaseSeconds, ...params, limit],
    );
    const rows: Array<Record<string, unknown>> = await this.dataSource.query(
      `SELECT id, url, health_status, consecutive_failures, consecutive_successes,
              (last_checked_at IS NULL OR last_checked_at < UTC_TIMESTAMP(3) - INTERVAL ? SECOND) AS stale
         FROM services
        WHERE lease_owner = ? AND lease_until > UTC_TIMESTAMP(3) AND deleted_at IS NULL
          AND ${where}`,
      [
        this.cfg.intervalSeconds * STALE_AFTER_INTERVALS,
        this.instanceId,
        ...params,
      ],
    );
    return rows.map((r) => {
      // After a long gap (the host slept, or monitoring was paused) old streaks
      // say nothing about "in a row": start counting again. The health status
      // itself is kept, so an UNHEALTHY service still needs real recoveries.
      const stale = Number(r.stale) === 1;
      return {
        id: Number(r.id),
        url: String(r.url),
        healthStatus: r.health_status as HealthStatus,
        consecutiveFailures: stale ? 0 : Number(r.consecutive_failures),
        consecutiveSuccesses: stale ? 0 : Number(r.consecutive_successes),
      };
    });
  }

  private async checkAndRecord(svc: ClaimedService): Promise<CheckRecord> {
    // The network call happens OUTSIDE any transaction: never hold a DB
    // connection or row lock while waiting on a remote server.
    const outcome = await this.probe.probe(svc.url);
    const checkedAt = new Date();
    const result = classify(outcome, this.cfg.thresholds);
    const next = nextHealth(
      {
        status: svc.healthStatus,
        consecutiveFailures: svc.consecutiveFailures,
        consecutiveSuccesses: svc.consecutiveSuccesses,
      },
      result,
      this.cfg.thresholds,
    );

    const recorded = await this.dataSource.transaction(async (manager) => {
      // Only write if we still own the lease and the URL was not changed
      // meanwhile (a result for an old URL would be misleading).
      const upd: { affectedRows?: number } = await manager.query(
        `UPDATE services
            SET health_status = ?, consecutive_failures = ?, consecutive_successes = ?,
                last_checked_at = ?, last_response_time_ms = ?,
                next_check_at = UTC_TIMESTAMP(3) + INTERVAL ? SECOND,
                lease_owner = NULL, lease_until = NULL
          WHERE id = ? AND lease_owner = ? AND url = ? AND deleted_at IS NULL`,
        [
          next.status,
          Math.min(next.consecutiveFailures, 65535),
          Math.min(next.consecutiveSuccesses, 65535),
          checkedAt,
          outcome.responseTimeMs,
          this.cfg.intervalSeconds,
          svc.id,
          this.instanceId,
          svc.url,
        ],
      );
      if (!upd.affectedRows) return false;
      await manager.getRepository(HealthCheck).insert({
        serviceId: svc.id,
        checkedAt,
        result,
        statusCode: outcome.statusCode,
        responseTimeMs: outcome.responseTimeMs,
        errorMessage: outcome.error,
      });
      // Same transaction: the check result and the incident it opens or
      // resolves are committed together, or not at all.
      await this.incidents.onCheckRecorded(manager, {
        serviceId: svc.id,
        previous: svc.healthStatus,
        next: next.status,
        outcome,
        checkedAt,
        failureThreshold: this.cfg.thresholds.failureThreshold,
      });
      return true;
    });

    if (recorded && next.status !== svc.healthStatus) {
      const fields = {
        serviceId: svc.id,
        from: svc.healthStatus,
        to: next.status,
      };
      if (next.status === HealthStatus.Unhealthy)
        this.logger.warn('Service became unhealthy', fields);
      else this.logger.log('Service health changed', fields);
    }
    if (result === CheckResult.Down && recorded) {
      this.logger.warn('Health check failed', {
        serviceId: svc.id,
        statusCode: outcome.statusCode,
        error: outcome.error,
      });
    }
    return {
      serviceId: svc.id,
      result,
      statusCode: outcome.statusCode,
      responseTimeMs: outcome.responseTimeMs,
      error: outcome.error,
      checkedAt,
      previousStatus: svc.healthStatus,
      newStatus: next.status,
      recorded,
    };
  }

  private async releaseLease(serviceId: number) {
    await this.dataSource.query(
      `UPDATE services
          SET lease_owner = NULL, lease_until = NULL,
              next_check_at = UTC_TIMESTAMP(3) + INTERVAL ? SECOND
        WHERE id = ? AND lease_owner = ?`,
      [this.cfg.intervalSeconds, serviceId, this.instanceId],
    );
  }
}

/** Runs `fn` over items with at most `limit` in flight. */
export async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
}
