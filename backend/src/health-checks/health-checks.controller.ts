import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator.js';
import { MonitoringService } from '../monitoring/monitoring.service.js';
import { UserRole } from '../users/user.entity.js';
import {
  HealthSummaryDto,
  ListHealthChecksQueryDto,
  WindowQueryDto,
} from './dto/health-check.dto.js';
import { HealthChecksService } from './health-checks.service.js';

@ApiTags('Health checks')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('services/:id')
export class HealthChecksController {
  constructor(
    private readonly checks: HealthChecksService,
    private readonly monitoring: MonitoringService,
  ) {}

  @Get('health-checks')
  @ApiOperation({
    summary: 'Health-check history of a service, newest first (paginated)',
  })
  list(
    @Param('id', ParseIntPipe) id: number,
    @Query() q: ListHealthChecksQueryDto,
  ) {
    return this.checks.list(id, q);
  }

  @Get('health-checks/summary')
  @ApiOperation({
    summary: 'Uptime, average and p95 response time over the last N hours',
  })
  @ApiOkResponse({ type: HealthSummaryDto })
  summary(@Param('id', ParseIntPipe) id: number, @Query() q: WindowQueryDto) {
    return this.checks.summary(id, q.hours);
  }

  @Get('health-checks/series')
  @ApiOperation({
    summary: 'Response time and failures in time buckets (about 48 points)',
  })
  series(@Param('id', ParseIntPipe) id: number, @Query() q: WindowQueryDto) {
    return this.checks.series(id, q.hours);
  }

  @Post('check')
  @Roles(UserRole.Admin)
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Run a health check now (admin). Same safety rules as scheduled checks',
  })
  @ApiResponse({
    status: 409,
    description: 'A check for this service is already running',
  })
  checkNow(@Param('id', ParseIntPipe) id: number) {
    return this.monitoring.checkNow(id);
  }
}
