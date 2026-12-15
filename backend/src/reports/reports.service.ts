import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IncidentSeverity } from '../incidents/incident.entity.js';
import { CsvColumn, toCsv } from './csv.js';
import type { ReportType } from './reports.dto.js';

type Row = Record<string, string | number | Date | null>;
type W = { from: Date; to: Date };
const n = (v: unknown) => (v == null ? 0 : Number(v));
const round = (v: unknown) => (v == null ? null : Math.round(Number(v)));
const pct = (part: number, total: number) =>
  total ? Math.round((10000 * part) / total) / 100 : null;

export type Report = {
  type: ReportType;
  from: Date;
  to: Date;
  summary: Record<string, unknown>;
  rows: Array<Record<string, unknown>>;
  columns: CsvColumn<Record<string, unknown>>[];
};

/**
 * Reports over an explicit [from, to) window. The client sends local-day
 * boundaries with their UTC offset (e.g. ...T00:00:00+05:30), so "daily" and
 * "weekly" match the reader's calendar while the database stays in UTC.
 */
@Injectable()
export class ReportsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  build(type: ReportType, w: W): Promise<Report> {
    switch (type) {
      case 'incident-summary':
        return this.incidentSummary(w);
      case 'service-health':
        return this.serviceHealth(w);
      case 'response-times':
        return this.responseTimes(w);
      case 'incident-severity':
        return this.incidentSeverity(w);
    }
  }

  toCsv(r: Report): string {
    return toCsv(r.rows, r.columns);
  }

  /** Incidents opened in the window, with how each one went. */
  private async incidentSummary(w: W): Promise<Report> {
    const rows: Row[] = await this.db.query(
      `SELECT i.id, i.title, i.severity, i.status, i.created_at, i.recovered_at, i.resolved_at,
              i.resolution_type, rb.full_name AS resolved_by, s.name AS service, s.environment,
              a.acknowledged_at, ab.full_name AS acknowledged_by,
              TIMESTAMPDIFF(SECOND, i.created_at, COALESCE(i.resolved_at, LEAST(UTC_TIMESTAMP(), ?))) AS duration_s
         FROM incidents i
         JOIN services s ON s.id = i.service_id
         LEFT JOIN users rb ON rb.id = i.resolved_by_id
         LEFT JOIN alerts a ON a.incident_id = i.id
         LEFT JOIN users ab ON ab.id = a.acknowledged_by_id
        WHERE i.created_at >= ? AND i.created_at < ?
        ORDER BY i.created_at, i.id`,
      [w.to, w.from, w.to],
    );
    const list = rows.map((r) => ({
      id: n(r.id),
      title: r.title,
      service: r.service,
      environment: r.environment,
      severity: r.severity,
      status: r.status,
      openedAt: r.created_at,
      acknowledgedAt: r.acknowledged_at,
      acknowledgedBy: r.acknowledged_by,
      recoveredAt: r.recovered_at,
      resolvedAt: r.resolved_at,
      resolution: r.resolution_type,
      resolvedBy: r.resolved_by,
      durationSeconds: n(r.duration_s),
    }));
    const resolved = list.filter((r) => r.resolvedAt);
    const byService = new Map<string, number>();
    for (const r of list)
      byService.set(
        String(r.service),
        (byService.get(String(r.service)) ?? 0) + 1,
      );
    return {
      type: 'incident-summary',
      ...w,
      summary: {
        opened: list.length,
        resolved: resolved.length,
        stillActive: list.filter((r) => r.status !== 'RESOLVED').length,
        autoResolved: resolved.filter((r) => r.resolution === 'AUTO_RECOVERY')
          .length,
        bySeverity: Object.fromEntries(
          Object.values(IncidentSeverity).map((s) => [
            s,
            list.filter((r) => r.severity === s).length,
          ]),
        ),
        mttrSeconds: resolved.length
          ? Math.round(
              resolved.reduce((a, r) => a + r.durationSeconds, 0) /
                resolved.length,
            )
          : null,
        topServices: [...byService.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([service, count]) => ({ service, count })),
      },
      rows: list,
      columns: [
        { header: 'Incident ID', value: (r) => r.id },
        { header: 'Title', value: (r) => r.title },
        { header: 'Service', value: (r) => r.service },
        { header: 'Environment', value: (r) => r.environment },
        { header: 'Severity', value: (r) => r.severity },
        { header: 'Status', value: (r) => r.status },
        { header: 'Opened (UTC)', value: (r) => r.openedAt },
        { header: 'Acknowledged (UTC)', value: (r) => r.acknowledgedAt },
        { header: 'Acknowledged by', value: (r) => r.acknowledgedBy },
        { header: 'Recovered (UTC)', value: (r) => r.recoveredAt },
        { header: 'Resolved (UTC)', value: (r) => r.resolvedAt },
        { header: 'Resolution', value: (r) => r.resolution },
        { header: 'Resolved by', value: (r) => r.resolvedBy },
        { header: 'Duration (s)', value: (r) => r.durationSeconds },
      ],
    };
  }

  /** Every current service: checks, uptime and incidents in the window. */
  private async serviceHealth(w: W): Promise<Report> {
    const rows: Row[] = await this.db.query(
      `SELECT s.id, s.name, s.environment, s.health_status, s.monitoring_enabled,
              COUNT(h.id) AS checks, SUM(h.result = 'UP') AS up, SUM(h.result = 'DEGRADED') AS slow,
              SUM(h.result = 'DOWN') AS down,
              AVG(CASE WHEN h.result <> 'DOWN' THEN h.response_time_ms END) AS avg_ms,
              (SELECT COUNT(*) FROM incidents i WHERE i.service_id = s.id AND i.created_at >= ? AND i.created_at < ?) AS incidents
         FROM services s
         LEFT JOIN health_checks h ON h.service_id = s.id AND h.checked_at >= ? AND h.checked_at < ?
        WHERE s.deleted_at IS NULL
        GROUP BY s.id
        ORDER BY s.environment = 'PRODUCTION' DESC, s.name`,
      [w.from, w.to, w.from, w.to],
    );
    const list = rows.map((r) => {
      const checks = n(r.checks);
      return {
        id: n(r.id),
        service: r.name,
        environment: r.environment,
        currentHealth: r.health_status,
        monitored: Boolean(n(r.monitoring_enabled)),
        checks,
        up: n(r.up),
        slow: n(r.slow),
        down: n(r.down),
        uptimePercent: pct(n(r.up) + n(r.slow), checks),
        avgResponseMs: round(r.avg_ms),
        incidents: n(r.incidents),
      };
    });
    const totalChecks = list.reduce((a, r) => a + r.checks, 0);
    return {
      type: 'service-health',
      ...w,
      summary: {
        services: list.length,
        checks: totalChecks,
        uptimePercent: pct(
          list.reduce((a, r) => a + r.up + r.slow, 0),
          totalChecks,
        ),
        incidents: list.reduce((a, r) => a + r.incidents, 0),
        servicesWithFailures: list.filter((r) => r.down > 0).length,
      },
      rows: list,
      columns: [
        { header: 'Service', value: (r) => r.service },
        { header: 'Environment', value: (r) => r.environment },
        { header: 'Current health', value: (r) => r.currentHealth },
        { header: 'Monitored', value: (r) => (r.monitored ? 'yes' : 'no') },
        { header: 'Checks', value: (r) => r.checks },
        { header: 'Up', value: (r) => r.up },
        { header: 'Slow', value: (r) => r.slow },
        { header: 'Down', value: (r) => r.down },
        { header: 'Uptime %', value: (r) => r.uptimePercent },
        { header: 'Avg response (ms)', value: (r) => r.avgResponseMs },
        { header: 'Incidents opened', value: (r) => r.incidents },
      ],
    };
  }

  /** Response-time distribution per service (successful checks only). */
  private async responseTimes(w: W): Promise<Report> {
    const rows: Row[] = await this.db.query(
      `SELECT s.id, s.name, s.environment,
              COUNT(h.response_time_ms) AS samples,
              MIN(h.response_time_ms) AS min_ms, AVG(h.response_time_ms) AS avg_ms, MAX(h.response_time_ms) AS max_ms
         FROM services s
         LEFT JOIN health_checks h ON h.service_id = s.id AND h.checked_at >= ? AND h.checked_at < ?
              AND h.result <> 'DOWN' AND h.response_time_ms IS NOT NULL
        WHERE s.deleted_at IS NULL
        GROUP BY s.id
        ORDER BY avg_ms IS NULL, avg_ms DESC, s.name`,
      [w.from, w.to],
    );
    // p95 per service in one pass with a window function (MySQL 8).
    const p95Rows: Row[] = await this.db.query(
      `SELECT service_id, MIN(response_time_ms) AS p95 FROM (
          SELECT service_id, response_time_ms,
                 CUME_DIST() OVER (PARTITION BY service_id ORDER BY response_time_ms) AS cd
            FROM health_checks
           WHERE checked_at >= ? AND checked_at < ? AND result <> 'DOWN' AND response_time_ms IS NOT NULL
        ) ranked WHERE cd >= 0.95 GROUP BY service_id`,
      [w.from, w.to],
    );
    const p95 = new Map(p95Rows.map((r) => [n(r.service_id), n(r.p95)]));
    const list = rows.map((r) => ({
      id: n(r.id),
      service: r.name,
      environment: r.environment,
      samples: n(r.samples),
      minMs: r.min_ms == null ? null : n(r.min_ms),
      avgMs: round(r.avg_ms),
      p95Ms: p95.get(n(r.id)) ?? null,
      maxMs: r.max_ms == null ? null : n(r.max_ms),
    }));
    const withData = list.filter((r) => r.samples > 0);
    const allSamples = withData.reduce((a, r) => a + r.samples, 0);
    return {
      type: 'response-times',
      ...w,
      summary: {
        services: list.length,
        samples: allSamples,
        /** Sample-weighted mean across services. */
        avgMs: allSamples
          ? Math.round(
              withData.reduce((a, r) => a + (r.avgMs ?? 0) * r.samples, 0) /
                allSamples,
            )
          : null,
        slowest: withData[0]
          ? { service: withData[0].service, avgMs: withData[0].avgMs }
          : null,
      },
      rows: list,
      columns: [
        { header: 'Service', value: (r) => r.service },
        { header: 'Environment', value: (r) => r.environment },
        { header: 'Samples', value: (r) => r.samples },
        { header: 'Min (ms)', value: (r) => r.minMs },
        { header: 'Average (ms)', value: (r) => r.avgMs },
        { header: 'p95 (ms)', value: (r) => r.p95Ms },
        { header: 'Max (ms)', value: (r) => r.maxMs },
      ],
    };
  }

  /** Incidents by severity: volume, how fast they were acknowledged and resolved. */
  private async incidentSeverity(w: W): Promise<Report> {
    const rows: Row[] = await this.db.query(
      `SELECT i.severity, COUNT(*) AS opened, SUM(i.status = 'RESOLVED') AS resolved,
              SUM(i.resolution_type = 'AUTO_RECOVERY') AS auto_resolved,
              AVG(CASE WHEN i.resolved_at IS NOT NULL THEN TIMESTAMPDIFF(SECOND, i.created_at, i.resolved_at) END) AS mttr,
              AVG(CASE WHEN a.acknowledged_at IS NOT NULL THEN TIMESTAMPDIFF(SECOND, i.created_at, a.acknowledged_at) END) AS mtta
         FROM incidents i LEFT JOIN alerts a ON a.incident_id = i.id
        WHERE i.created_at >= ? AND i.created_at < ?
        GROUP BY i.severity`,
      [w.from, w.to],
    );
    const bySev = new Map(rows.map((r) => [String(r.severity), r]));
    const list = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((severity) => {
      const r = bySev.get(severity);
      return {
        severity,
        opened: n(r?.opened),
        resolved: n(r?.resolved),
        autoResolved: n(r?.auto_resolved),
        mttaSeconds: round(r?.mtta),
        mttrSeconds: round(r?.mttr),
      };
    });
    return {
      type: 'incident-severity',
      ...w,
      summary: {
        opened: list.reduce((a, r) => a + r.opened, 0),
        resolved: list.reduce((a, r) => a + r.resolved, 0),
      },
      rows: list,
      columns: [
        { header: 'Severity', value: (r) => r.severity },
        { header: 'Opened', value: (r) => r.opened },
        { header: 'Resolved', value: (r) => r.resolved },
        { header: 'Auto-resolved', value: (r) => r.autoResolved },
        { header: 'Mean time to acknowledge (s)', value: (r) => r.mttaSeconds },
        { header: 'Mean time to resolve (s)', value: (r) => r.mttrSeconds },
      ],
    };
  }
}
