import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { HealthService } from './health.service.js';

@ApiTags('Health')
@Public() // probes are called by load balancers without credentials
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Liveness: the process is running. Never touches the database. */
  @Get('health')
  @ApiOperation({ summary: 'Liveness probe' })
  live() {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /** Readiness: the app can serve requests (database reachable). */
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (checks MySQL)' })
  async ready() {
    const db = await this.health.checkDatabase();
    if (!db.up) {
      throw new ServiceUnavailableException({ status: 'error', database: db });
    }
    return { status: 'ok', database: db };
  }
}
