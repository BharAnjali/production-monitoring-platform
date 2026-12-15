import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  REPORT_TYPES,
  ReportQueryDto,
  ReportType,
  reportWindow,
} from './reports.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiCookieAuth('access_token')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get(':type')
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) // reports scan many rows
  @ApiOperation({
    summary:
      'Build a report for [from, to). format=csv downloads it as a CSV file',
  })
  @ApiParam({ name: 'type', enum: REPORT_TYPES })
  @ApiProduces('application/json', 'text/csv')
  async get(
    @Param('type') type: string,
    @Query() q: ReportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(REPORT_TYPES as readonly string[]).includes(type)) {
      throw new BadRequestException(
        `Unknown report. Use one of: ${REPORT_TYPES.join(', ')}`,
      );
    }
    const report = await this.reports.build(
      type as ReportType,
      reportWindow(q),
    );
    if (q.format === 'csv') {
      const day = (d: string) => d.slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${type}_${day(q.from)}_${day(q.to)}.csv"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      return this.reports.toCsv(report);
    }
    const { columns: _columns, ...json } = report;
    return json;
  }
}
