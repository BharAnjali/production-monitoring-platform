import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { normalizeEmail } from '../../users/dto/create-user.dto.js';

export class LoginDto {
  @ApiProperty({ example: 'admin@pmp.local' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  // No strength rules here: only check that something sensible was sent.
  @ApiProperty({ example: 'your-password' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password: string;
}
