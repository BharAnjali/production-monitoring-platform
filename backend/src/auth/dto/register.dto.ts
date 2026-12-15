import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { normalizeEmail, trim } from '../../users/dto/create-user.dto.js';
import { IsStrongPassword } from '../../users/password.policy.js';

/**
 * Self-registration. Deliberately has no `role` field: the global
 * ValidationPipe rejects unknown properties, so nobody can register as ADMIN.
 */
export class RegisterDto {
  @ApiProperty({ example: 'dev@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Rahul Verma' })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  fullName: string;

  @IsStrongPassword()
  password: string;
}
