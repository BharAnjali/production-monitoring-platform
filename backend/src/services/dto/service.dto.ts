import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import {
  HealthStatus,
  Service,
  ServiceEnvironment,
} from '../service.entity.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const toBool = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key] === 'true' ? true : obj[key] === 'false' ? false : obj[key];

export class CreateServiceDto {
  @ApiProperty({ example: 'payments-api' })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  name: string;

  @ApiPropertyOptional({ example: 'Card payments and refunds', nullable: true })
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  @IsOptional()
  description?: string | null;

  @ApiProperty({
    enum: ServiceEnvironment,
    example: ServiceEnvironment.Production,
  })
  @IsEnum(ServiceEnvironment)
  environment: ServiceEnvironment;

  /** Syntax is checked here; reachability and SSRF rules in UrlSafetyService. */
  @ApiProperty({ example: 'https://api.example.com/health' })
  @Transform(trim)
  @IsString()
  @Length(8, 2048)
  url: string;

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  monitoringEnabled?: boolean;
}

export class UpdateServiceDto extends PartialType(CreateServiceDto) {}

export const SERVICE_SORTS = ['health', 'name', 'updated'] as const;
export type ServiceSort = (typeof SERVICE_SORTS)[number];

export class ListServicesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches name, URL or description' })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ enum: ServiceEnvironment })
  @IsEnum(ServiceEnvironment)
  @IsOptional()
  environment?: ServiceEnvironment;

  @ApiPropertyOptional({ enum: HealthStatus })
  @IsEnum(HealthStatus)
  @IsOptional()
  healthStatus?: HealthStatus;

  @ApiPropertyOptional()
  @Transform(toBool)
  @IsBoolean()
  @IsOptional()
  monitoringEnabled?: boolean;

  @ApiPropertyOptional({
    enum: SERVICE_SORTS,
    default: 'health',
    description: 'health = worst first',
  })
  @IsIn(SERVICE_SORTS)
  @IsOptional()
  sort: ServiceSort = 'health';
}

export class ServiceResponseDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
  @ApiProperty({ nullable: true, type: String }) description: string | null;
  @ApiProperty({ enum: ServiceEnvironment }) environment: ServiceEnvironment;
  @ApiProperty() url: string;
  @ApiProperty({ enum: HealthStatus }) healthStatus: HealthStatus;
  @ApiProperty() monitoringEnabled: boolean;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  lastCheckedAt: Date | null;
  @ApiProperty({ nullable: true, type: Number }) lastResponseTimeMs:
    number | null;
  @ApiProperty({
    nullable: true,
    type: Object,
    example: { id: 1, fullName: 'Asha Admin' },
  })
  createdBy: { id: number; fullName: string } | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;

  static from(s: Service): ServiceResponseDto {
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      environment: s.environment,
      url: s.url,
      healthStatus: s.healthStatus,
      monitoringEnabled: s.monitoringEnabled,
      lastCheckedAt: s.lastCheckedAt,
      lastResponseTimeMs: s.lastResponseTimeMs,
      createdBy: s.createdBy
        ? { id: s.createdBy.id, fullName: s.createdBy.fullName }
        : null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }
}

export class ServiceListItemDto extends ServiceResponseDto {
  @ApiProperty({
    enum: ['UP', 'DEGRADED', 'DOWN'],
    isArray: true,
    description: 'Last 30 results, oldest first',
  })
  recentResults: string[];
}

export class ServiceStatsDto {
  @ApiProperty({ example: 12 }) total: number;
  @ApiProperty({ example: { PRODUCTION: 5, STAGING: 4, DEVELOPMENT: 3 } })
  byEnvironment: Record<ServiceEnvironment, number>;
  @ApiProperty({
    example: { HEALTHY: 8, DEGRADED: 1, UNHEALTHY: 1, UNKNOWN: 2 },
  })
  byHealth: Record<HealthStatus, number>;
}
