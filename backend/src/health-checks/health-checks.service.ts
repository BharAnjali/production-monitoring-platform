import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { paginate, Paginated } from '../common/dto/pagination.dto.js';
import { Service } from '../services/service.entity.js';
import {
  HealthCheckResponseDto,
  HealthSummaryDto,
  ListHealthChecksQueryDto,
  SeriesPointDto,
} from './dto/health-check.dto.js';
import { CheckResult, HealthCheck } from './health-check.entity.js';

/** About this many points per chart, whatever the window. */
const TARGET_POINTS = 48;

@Injectable()
export class HealthChecksService {
  constructor(
    @InjectRepository(HealthCheck)
    private readonly checks: Repository<HealthCheck>,
    @InjectRepository(Service) private readonly services: Repository<Service>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async list(
    serviceId: number,
    q: ListHealthChecksQueryDto,
  ): Promise<Paginated<HealthCheckResponseDto>> {
    await this.assertService(serviceId);
    const [rows, total] = await this.checks.findAndCount({
      where: { serviceId, ...(q.result ? { result: q.result } : {}) },
      order: { checkedAt: 'DESC', id: 'DESC' }, // uses index (service_id, checked_at)
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return paginate(
      rows.map((r) => HealthCheckResponseDto.from(r)),
      total,
      q,
    );
  }

  async summary(serviceId: number, hours: number): Promise<HealthSummaryDto> {
    await this.assertService(serviceId);
    const [agg]: Array<Record<string, string | null>> =
      await this.dataSource.query(
        `SELECT COUNT(*) AS total,
              SUM(result = 'UP') AS up,
              SUM(result = 'DEGRADED') AS degraded,
              SUM(result = 'DOWN') AS down,
              AVG(CASE WHEN result <> 'DOWN' THEN response_time_ms END) AS avg_ms,
              SUM(result <> 'DOWN' AND response_time_ms IS NOT NULL) AS timed
         FROM health_checks
        WHERE service_id = ? AND checked_at >= UTC_TIMESTAMP(3) - INTERVAL ? HOUR`,
        [serviceId, hours],
      );
    const total = Number(agg.total ?? 0);
    const up = Number(agg.up ?? 0);
    const degraded = Number(agg.degraded ?? 0);
    const timed = Number(agg.timed ?? 0);

    // p95 without window functions: the value at the 95th-percentile offset.
    let p95: number | null = null;
    if (timed > 0) {
      const offset = Math.min(timed - 1, Math.ceil(0.95 * timed) - 1);
      const [row]: Array<{ response_time_ms: number }> =
        await this.dataSource.query(
          `SELECT response_time_ms FROM health_checks
          WHERE service_id = ? AND checked_at >= UTC_TIMESTAMP(3) - INTERVAL ? HOUR
            AND result <> 'DOWN' AND response_time_ms IS NOT NULL
          ORDER BY response_time_ms LIMIT 1 OFFSET ?`,
          [serviceId, hours, offset],
        );
      p95 = row ? Number(row.response_time_ms) : null;
    }

    return {
      hours,
      total,
      up,
      degraded,
      down: Number(agg.down ?? 0),
      uptimePercent: total ? round((100 * (up + degraded)) / total, 2) : null,
      avgResponseMs: agg.avg_ms != null ? Math.round(Number(agg.avg_ms)) : null,
      p95ResponseMs: p95,
    };
  }

  /** Time buckets for the response-time chart. Empty buckets are returned too, so gaps show as gaps. */
  async series(
    serviceId: number,
    hours: number,
  ): Promise<{ bucketSeconds: number; points: SeriesPointDto[] }> {
    await this.assertService(serviceId);
    const bucketSeconds = Math.max(
      60,
      Math.round((hours * 3600) / TARGET_POINTS / 60) * 60,
    );
    // TIMESTAMPDIFF from the epoch is time-zone independent (UNIX_TIMESTAMP is not).
    const rows: Array<Record<string, string | null>> =
      await this.dataSource.query(
        `SELECT FLOOR(TIMESTAMPDIFF(SECOND, '1970-01-01', checked_at) / ?) * ? AS bucket,
              COUNT(*) AS checks,
              SUM(result = 'DOWN') AS down,
              AVG(CASE WHEN result <> 'DOWN' THEN response_time_ms END) AS avg_ms,
              MAX(CASE WHEN result <> 'DOWN' THEN response_time_ms END) AS max_ms
         FROM health_checks
        WHERE service_id = ? AND checked_at >= UTC_TIMESTAMP(3) - INTERVAL ? HOUR
        GROUP BY bucket
        ORDER BY bucket`,
        [bucketSeconds, bucketSeconds, serviceId, hours],
      );
    const byBucket = new Map(rows.map((r) => [Number(r.bucket), r]));
    const end = Math.floor(Date.now() / 1000 / bucketSeconds) * bucketSeconds;
    const start =
      end -
      Math.ceil((hours * 3600) / bucketSeconds) * bucketSeconds +
      bucketSeconds;
    const points: SeriesPointDto[] = [];
    for (let b = start; b <= end; b += bucketSeconds) {
      const r = byBucket.get(b);
      points.push({
        t: new Date(b * 1000).toISOString(),
        checks: r ? Number(r.checks) : 0,
        down: r ? Number(r.down) : 0,
        avgResponseMs: r?.avg_ms != null ? Math.round(Number(r.avg_ms)) : null,
        maxResponseMs: r?.max_ms != null ? Number(r.max_ms) : null,
      });
    }
    return { bucketSeconds, points };
  }

  /** Last `n` results per service, oldest first, for the heartbeat strips on the list page. */
  async recentResults(
    serviceIds: number[],
    n = 30,
  ): Promise<Map<number, CheckResult[]>> {
    const out = new Map<number, CheckResult[]>(
      serviceIds.map((id) => [id, []]),
    );
    if (serviceIds.length === 0) return out;
    const rows: Array<{ service_id: number; result: CheckResult }> =
      await this.dataSource.query(
        `SELECT service_id, result FROM (
         SELECT service_id, result, checked_at,
                ROW_NUMBER() OVER (PARTITION BY service_id ORDER BY checked_at DESC, id DESC) AS rn
           FROM health_checks
          WHERE service_id IN (?)
       ) ranked
       WHERE rn <= ?
       ORDER BY service_id, checked_at ASC`,
        [serviceIds, n],
      );
    for (const r of rows) out.get(Number(r.service_id))?.push(r.result);
    return out;
  }

  private async assertService(id: number) {
    if (!(await this.services.existsBy({ id })))
      throw new NotFoundException('Service not found');
  }
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
