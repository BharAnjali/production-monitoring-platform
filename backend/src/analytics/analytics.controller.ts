import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { HoursQueryDto, TrendQueryDto } from './analytics.dto.js';
import { AnalyticsService } from './analytics.service.js';

@ApiTags('Analytics')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @ApiOperation({
    summary:
      'Headline numbers: services by health, uptime, response time, incidents, MTTA/MTTR',
  })
  overview(@Query() q: HoursQueryDto) {
    return this.analytics.overview(q.hours);
  }

  @Get('incident-trend')
  @ApiOperation({
    summary: 'Incidents opened per day (viewer time zone) by severity',
  })
  trend(@Query() q: TrendQueryDto) {
    return this.analytics.incidentTrend(q.days, q.tzOffsetMinutes);
  }

  @Get('services')
  @ApiOperation({
    summary:
      'Per-service checks, failures, uptime and response time, most failures first',
  })
  services(@Query() q: HoursQueryDto) {
    return this.analytics.serviceStats(q.hours);
  }
}
