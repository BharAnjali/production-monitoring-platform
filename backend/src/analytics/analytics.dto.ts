import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class HoursQueryDto {
  @ApiPropertyOptional({ default: 24, minimum: 1, maximum: 720 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  @IsOptional()
  hours: number = 24;
}

export class TrendQueryDto {
  @ApiPropertyOptional({ default: 14, minimum: 1, maximum: 90 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  @IsOptional()
  days: number = 14;

  /** Viewer's offset from UTC in minutes (e.g. 330 for IST), so days are the viewer's days. */
  @ApiPropertyOptional({ default: 0, minimum: -720, maximum: 840 })
  @Type(() => Number)
  @IsInt()
  @Min(-720)
  @Max(840)
  @IsOptional()
  tzOffsetMinutes: number = 0;
}
