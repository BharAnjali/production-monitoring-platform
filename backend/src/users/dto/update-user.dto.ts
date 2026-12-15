import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { UserRole } from '../user.entity.js';
import { trim } from './create-user.dto.js';

/** Admin-only partial update. Passwords are not changed through this endpoint. */
export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Priya Sharma' })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @IsOptional()
  fullName?: string;

  @ApiPropertyOptional({ enum: UserRole })
  @IsEnum(UserRole)
  @IsOptional()
  role?: UserRole;

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
