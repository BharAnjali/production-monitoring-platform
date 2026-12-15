import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IncidentSeverity } from '../incidents/incident.entity.js';
import { HealthStatus } from '../services/service.entity.js';

type Row = Record<string, string | number | null>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const numOrNull = (v: unknown) => (v == null ? null : Number(v));
const pct = (part: number, total: number) =>
  total ? Math.round((10000 * part) / total) / 100 : null;

/**
 * Dashboard numbers. Every figure is a MySQL aggregation over live tables;
 * nothing is cached or hardcoded. Deleted services are excluded throughout.
 * All windows use UTC_TIMESTAMP() (sessions run in UTC, ADR-013).
 */
@Injectable()
export class AnalyticsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async overview(hours: number) {
    const services: Row[] = await this.db.query(
      `SELECT health_status AS h, monitoring_enabled AS m, COUNT(*) AS n
         FROM services WHERE deleted_at IS NULL GROUP BY health_status, monitoring_enabled`,
    );
    const byHealth = Object.fromEntries(
      Object.values(HealthStatus).map((h) => [h, 0]),
    ) as Record<HealthStatus, number>;
    let total = 0;
    let paused = 0;
    for (const r of services) {
      byHealth[r.h as HealthStatus] += num(r.n);
      total += num(r.n);
      if (!num(r.m)) paused += num(r.n);
    }

    const [checks]: Row[] = await this.db.query(
      `SELECT COUNT(*) AS total, SUM(h.result <> 'DOWN') AS ok,
              AVG(CASE WHEN h.result <> 'DOWN' THEN h.response_time_ms END) AS avg_ms
         FROM health_checks h JOIN services s ON s.id = h.service_id AND s.deleted_at IS NULL
        WHERE h.checked_at >= UTC_TIMESTAMP(3) - INTERVAL ? HOUR`,
      [hours],
    );

    const activeRows: Row[] = await this.db.query(
      `SELECT severity, COUNT(*) AS n FROM incidents WHERE status <> 'RESOLVED' GROUP BY severity`,
    );
    const activeBySeverity = Object.fromEntries(
      Object.values(IncidentSeverity).map((s) => [s, 0]),
    ) as Record<IncidentSeverity, number>;
    for (const r of activeRows)
      activeBySeverity[r.severity as IncidentSeverity] = num(r.n);

    const [window]: Row[] = await this.db.query(
      `SELECT
         (SELECT COUNT(*) FROM incidents WHERE created_at >= UTC_TIMESTAMP() - INTERVAL ? HOUR) AS opened,
         (SELECT COUNT(*) FROM incidents WHERE resolved_at >= UTC_TIMESTAMP() - INTERVAL ? HOUR) AS resolved,
         (SELECT AVG(TIMESTAMPDIFF(SECOND, created_at, resolved_at)) FROM incidents
           WHERE resolved_at >= UTC_TIMESTAMP() - INTERVAL ? HOUR) AS mttr,
         (SELECT AVG(TIMESTAMPDIFF(SECOND, i.created_at, a.acknowledged_at)) FROM alerts a
            JOIN incidents i ON i.id = a.incident_id
           WHERE a.acknowledged_at >= UTC_TIMESTAMP() - INTERVAL ? HOUR) AS mtta`,
      [hours, hours, hours, hours],
    );

    const checkTotal = num(checks.total);
    return {
      hours,
      services: { total, monitored: total - paused, paused, byHealth },
      checks: {
        total: checkTotal,
        uptimePercent: pct(num(checks.ok), checkTotal),
        avgResponseMs:
          checks.avg_ms != null ? Math.round(Number(checks.avg_ms)) : null,
      },
      incidents: {
        active: Object.values(activeBySeverity).reduce((a, b) => a + b, 0),
        activeBySeverity,
        openedInWindow: num(window.opened),
        resolvedInWindow: num(window.resolved),
        /** Mean time to resolve / acknowledge, seconds, over incidents resolved / acknowledged in the window. */
        mttrSeconds:
          window.mttr != null ? Math.round(Number(window.mttr)) : null,
        mttaSeconds:
          window.mtta != null ? Math.round(Number(window.mtta)) : null,
      },
    };
  }

  /** Incidents opened per day (viewer's days) and severity, oldest first, gap days included. */
  async incidentTrend(days: number, tzOffsetMinutes: number) {
    const rows: Row[] = await this.db.query(
      `SELECT DATE_FORMAT(created_at + INTERVAL ? MINUTE, '%Y-%m-%d') AS day, severity, COUNT(*) AS n
         FROM incidents
        WHERE created_at >= ? 
        GROUP BY day, severity`,
      [tzOffsetMinutes, this.localDayStart(days - 1, tzOffsetMinutes)],
    );
    const out = this.localDays(days, tzOffsetMinutes).map((day) => ({
      day,
      ...(Object.fromEntries(
        Object.values(IncidentSeverity).map((s) => [s, 0]),
      ) as Record<IncidentSeverity, number>),
      total: 0,
    }));
    const byDay = new Map(out.map((d) => [d.day, d]));
    for (const r of rows) {
      const d = byDay.get(String(r.day));
      if (!d) continue;
      d[r.severity as IncidentSeverity] += num(r.n);
      d.total += num(r.n);
    }
    return { days, tzOffsetMinutes, points: out };
  }

  /** Per-service reliability over the window, most failures first. */
  async serviceStats(hours: number, limit = 50) {
    const rows: Row[] = await this.db.query(
      `SELECT s.id, s.name, s.environment, s.health_status,
              COUNT(h.id) AS checks,
              SUM(h.result = 'DOWN') AS failures,
              SUM(h.result = 'DEGRADED') AS slow,
              AVG(CASE WHEN h.result <> 'DOWN' THEN h.response_time_ms END) AS avg_ms,
              MAX(CASE WHEN h.result <> 'DOWN' THEN h.response_time_ms END) AS max_ms,
              (SELECT COUNT(*) FROM incidents i WHERE i.service_id = s.id
                 AND i.created_at >= UTC_TIMESTAMP() - INTERVAL ? HOUR) AS incidents
         FROM services s
         LEFT JOIN health_checks h ON h.service_id = s.id AND h.checked_at >= UTC_TIMESTAMP(3) - INTERVAL ? HOUR
        WHERE s.deleted_at IS NULL
        GROUP BY s.id
        ORDER BY failures DESC, avg_ms DESC, s.name
        LIMIT ?`,
      [hours, hours, limit],
    );
    return {
      hours,
      services: rows.map((r) => ({
        id: num(r.id),
        name: String(r.name),
        environment: r.environment,
        healthStatus: r.health_status,
        checks: num(r.checks),
        failures: num(r.failures),
        slow: num(r.slow),
        uptimePercent: pct(num(r.checks) - num(r.failures), num(r.checks)),
        avgResponseMs: r.avg_ms != null ? Math.round(Number(r.avg_ms)) : null,
        maxResponseMs: numOrNull(r.max_ms),
        incidents: num(r.incidents),
      })),
    };
  }

  /** YYYY-MM-DD of the last `n` viewer-local days, oldest first. */
  private localDays(n: number, offsetMinutes: number): string[] {
    const today = new Date(Date.now() + offsetMinutes * 60_000);
    return Array.from({ length: n }, (_, i) => {
      const d = new Date(
        Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate() - (n - 1 - i),
        ),
      );
      return d.toISOString().slice(0, 10);
    });
  }

  /** UTC instant of the viewer's local midnight `daysAgo` days ago. */
  private localDayStart(daysAgo: number, offsetMinutes: number): Date {
    const local = new Date(Date.now() + offsetMinutes * 60_000);
    const midnightLocalAsUtc = Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() - daysAgo,
    );
    return new Date(midnightLocalAsUtc - offsetMinutes * 60_000);
  }
}
