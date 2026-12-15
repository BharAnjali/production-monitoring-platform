import { ApiProperty } from '@nestjs/swagger';
import { User, UserRole } from '../user.entity.js';

/** What the API returns for a user. Never includes the password hash. */
export class UserResponseDto {
  @ApiProperty() id: number;
  @ApiProperty() email: string;
  @ApiProperty() fullName: string;
  @ApiProperty({ enum: UserRole }) role: UserRole;
  @ApiProperty() isActive: boolean;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  lastLoginAt: Date | null;
  @ApiProperty() createdAt: Date;

  static from(u: User): UserResponseDto {
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    };
  }
}
