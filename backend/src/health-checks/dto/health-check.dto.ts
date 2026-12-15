import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { CheckResult, HealthCheck } from '../health-check.entity.js';

export class ListHealthChecksQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CheckResult })
  @IsEnum(CheckResult)
  @IsOptional()
  result?: CheckResult;
}

export class WindowQueryDto {
  @ApiPropertyOptional({
    default: 24,
    minimum: 1,
    maximum: 720,
    description: 'Look-back window in hours',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  @IsOptional()
  hours: number = 24;
}

export class HealthCheckResponseDto {
  @ApiProperty() id: number;
  @ApiProperty() checkedAt: Date;
  @ApiProperty({ enum: CheckResult }) result: CheckResult;
  @ApiProperty({ nullable: true, type: Number }) statusCode: number | null;
  @ApiProperty({ nullable: true, type: Number }) responseTimeMs: number | null;
  @ApiProperty({ nullable: true, type: String }) errorMessage: string | null;

  static from(h: HealthCheck): HealthCheckResponseDto {
    return {
      id: h.id,
      checkedAt: h.checkedAt,
      result: h.result,
      statusCode: h.statusCode,
      responseTimeMs: h.responseTimeMs,
      errorMessage: h.errorMessage,
    };
  }
}

export class HealthSummaryDto {
  @ApiProperty() hours: number;
  @ApiProperty() total: number;
  @ApiProperty() up: number;
  @ApiProperty() degraded: number;
  @ApiProperty() down: number;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: '(up + degraded) / total, percent',
  })
  uptimePercent: number | null;
  @ApiProperty({ nullable: true, type: Number }) avgResponseMs: number | null;
  @ApiProperty({ nullable: true, type: Number }) p95ResponseMs: number | null;
}

export class SeriesPointDto {
  @ApiProperty({ description: 'Bucket start (UTC)' }) t: string;
  @ApiProperty() checks: number;
  @ApiProperty() down: number;
  @ApiProperty({ nullable: true, type: Number }) avgResponseMs: number | null;
  @ApiProperty({ nullable: true, type: Number }) maxResponseMs: number | null;
}
