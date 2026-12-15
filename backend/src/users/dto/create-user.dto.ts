import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsString, Length, MaxLength } from 'class-validator';
import { IsStrongPassword } from '../password.policy.js';
import { UserRole } from '../user.entity.js';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Admin-only: create a user with any role. */
export class CreateUserDto {
  @ApiProperty({ example: 'priya@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Priya Sharma' })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  fullName: string;

  @IsStrongPassword()
  password: string;

  @ApiProperty({ enum: UserRole, example: UserRole.Developer })
  @IsEnum(UserRole)
  role: UserRole;
}

export { normalizeEmail, trim };
