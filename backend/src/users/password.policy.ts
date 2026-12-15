import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * 10-72 characters with at least one letter and one digit.
 * bcrypt only uses the first 72 bytes, so longer input would be silently truncated.
 */
export const IsStrongPassword = () =>
  applyDecorators(
    ApiProperty({ example: 'Monitor-2026-pass', minLength: 10, maxLength: 72 }),
    IsString(),
    MinLength(10),
    MaxLength(72),
    Matches(/[A-Za-z]/, {
      message: 'password must contain at least one letter',
    }),
    Matches(/\d/, { message: 'password must contain at least one digit' }),
  );
