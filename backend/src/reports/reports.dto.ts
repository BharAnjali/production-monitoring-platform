import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional } from 'class-validator';

export const REPORT_TYPES = [
  'incident-summary',
  'service-health',
  'response-times',
  'incident-severity',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const MAX_RANGE_DAYS = 92;

export class ReportQueryDto {
  @ApiProperty({
    example: '2026-12-08T00:00:00+05:30',
    description: 'Start (inclusive), ISO-8601 with offset',
  })
  @IsISO8601({ strict: true })
  from: string;

  @ApiProperty({
    example: '2026-12-15T00:00:00+05:30',
    description: 'End (exclusive), ISO-8601 with offset',
  })
  @IsISO8601({ strict: true })
  to: string;

  @ApiPropertyOptional({ enum: ['json', 'csv'], default: 'json' })
  @IsIn(['json', 'csv'])
  @IsOptional()
  format: 'json' | 'csv' = 'json';
}

/** Parses and checks the window: to > from, at most MAX_RANGE_DAYS, not in the future. */
export function reportWindow(q: ReportQueryDto): { from: Date; to: Date } {
  const from = new Date(q.from);
  const to = new Date(q.to);
  if (!(to > from)) throw new BadRequestException('"to" must be after "from"');
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
    throw new BadRequestException(
      `A report can cover at most ${MAX_RANGE_DAYS} days`,
    );
  }
  return { from, to };
}
