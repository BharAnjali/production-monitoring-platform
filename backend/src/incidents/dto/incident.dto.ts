import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { IncidentSeverity, IncidentStatus } from '../incident.entity.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ListIncidentsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: [...Object.values(IncidentStatus), 'ACTIVE'],
    description: 'ACTIVE = OPEN or INVESTIGATING',
  })
  @IsIn([...Object.values(IncidentStatus), 'ACTIVE'])
  @IsOptional()
  status?: IncidentStatus | 'ACTIVE';

  @ApiPropertyOptional({ enum: IncidentSeverity })
  @IsEnum(IncidentSeverity)
  @IsOptional()
  severity?: IncidentSeverity;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  serviceId?: number;

  @ApiPropertyOptional({ description: 'Matches title or service name' })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  search?: string;
}

/** Manual triage. Status can only move OPEN <-> INVESTIGATING here; resolving has its own endpoint. */
export class UpdateIncidentDto {
  @ApiPropertyOptional({
    enum: [IncidentStatus.Open, IncidentStatus.Investigating],
  })
  @IsIn([IncidentStatus.Open, IncidentStatus.Investigating])
  @IsOptional()
  status?: IncidentStatus.Open | IncidentStatus.Investigating;

  @ApiPropertyOptional({ enum: IncidentSeverity })
  @IsEnum(IncidentSeverity)
  @IsOptional()
  severity?: IncidentSeverity;
}

export class ResolveIncidentDto {
  @ApiProperty({
    example: 'Rolled back release 2026.12.3; error rate back to normal.',
  })
  @Transform(trim)
  @IsString()
  @Length(5, 2000)
  resolutionNote: string;
}

export class CreateNoteDto {
  @ApiProperty({ example: 'Upstream payment gateway returns 503 since 10:42.' })
  @Transform(trim)
  @IsString()
  @Length(1, 5000)
  body: string;
}
