import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export type DatabaseHealth = { up: boolean; latencyMs: number };

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async checkDatabase(): Promise<DatabaseHealth> {
    const started = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      return { up: true, latencyMs: Date.now() - started };
    } catch (error) {
      // Log the reason for operators; the HTTP response stays generic.
      this.logger.error('Database readiness check failed', {
        error: (error as Error).message,
      });
      return { up: false, latencyMs: Date.now() - started };
    }
  }
}
