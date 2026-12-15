import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditAction, AuditEntity } from '../audit-logs/audit-actions.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { UserResponseDto } from '../users/dto/user-response.dto.js';
import { UserRole } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import type { SessionMeta } from './auth.types.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';
import { IssuedRefreshToken, TokenService } from './token.service.js';

export type Session = {
  user: UserResponseDto;
  accessToken: string;
  refreshToken: IssuedRefreshToken;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditLogsService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async register(dto: RegisterDto, meta: SessionMeta): Promise<Session> {
    if (!this.config.get('ALLOW_REGISTRATION', { infer: true })) {
      throw new ForbiddenException(
        'Self-registration is disabled. Ask an admin for an account.',
      );
    }
    const user = await this.users.create(
      {
        email: dto.email,
        fullName: dto.fullName,
        password: dto.password,
        role: UserRole.Developer,
      },
      { actorId: null, action: AuditAction.UserRegistered, ip: meta.ip },
    );
    // Registration signs the user in, so it counts as their first login.
    user.lastLoginAt = await this.users.recordLogin(user.id);
    this.logger.log('User registered', { userId: user.id });
    return this.startSession(UserResponseDto.from(user), meta);
  }

  async login(dto: LoginDto, meta: SessionMeta): Promise<Session> {
    const user = await this.users.findByEmailWithPassword(dto.email);
    // verify() runs bcrypt even when user is null: same timing either way.
    const passwordOk = await this.passwords.verify(
      dto.password,
      user?.passwordHash,
    );
    if (!user || !passwordOk || !user.isActive) {
      // Log the reason for operators; the caller always gets the same answer.
      this.logger.warn('Login failed', {
        reason: !user
          ? 'unknown_email'
          : !passwordOk
            ? 'bad_password'
            : 'inactive',
        userId: user?.id,
        ip: meta.ip,
      });
      throw new UnauthorizedException('Invalid email or password');
    }
    user.lastLoginAt = await this.users.recordLogin(user.id);
    await this.audit.record({
      actorId: user.id,
      action: AuditAction.UserLogin,
      entityType: AuditEntity.User,
      entityId: user.id,
      ipAddress: meta.ip,
    });
    this.logger.log('Login succeeded', { userId: user.id });
    return this.startSession(UserResponseDto.from(user), meta);
  }

  async refresh(
    cookieValue: string | undefined,
    meta: SessionMeta,
  ): Promise<Session> {
    if (!cookieValue) throw new UnauthorizedException('No refresh token');
    const outcome = await this.tokens.rotate(cookieValue, meta);
    if (outcome.kind === 'reuse-detected') {
      await this.audit.record({
        actorId: null,
        action: AuditAction.RefreshTokenReuseDetected,
        entityType: AuditEntity.User,
        entityId: outcome.userId,
        ipAddress: meta.ip,
      });
      throw new UnauthorizedException('Session revoked. Please sign in again.');
    }
    const user = await this.users.findActiveById(outcome.userId);
    if (!user) throw new UnauthorizedException('Account is inactive');
    return {
      user: UserResponseDto.from(user),
      accessToken: await this.tokens.signAccessToken(user.id),
      refreshToken: outcome.token,
    };
  }

  async logout(
    cookieValue: string | undefined,
    meta: SessionMeta,
  ): Promise<void> {
    const userId = await this.tokens.revoke(cookieValue);
    if (userId) {
      await this.audit.record({
        actorId: userId,
        action: AuditAction.UserLogout,
        entityType: AuditEntity.User,
        entityId: userId,
        ipAddress: meta.ip,
      });
    }
  }

  private async startSession(
    user: UserResponseDto,
    meta: SessionMeta,
  ): Promise<Session> {
    return {
      user,
      accessToken: await this.tokens.signAccessToken(user.id),
      refreshToken: await this.tokens.issueRefreshToken(user.id, meta),
    };
  }
}
