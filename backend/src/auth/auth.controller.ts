import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import {
  NodeEnv,
  type EnvironmentVariables,
} from '../config/env.validation.js';
import { UserResponseDto } from '../users/dto/user-response.dto.js';
import {
  clearAuthCookies,
  REFRESH_COOKIE,
  setAuthCookies,
} from './auth-cookies.js';
import type { AuthUser, SessionMeta } from './auth.types.js';
import { AuthService, Session } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { DemoPolicy } from './demo-policy.js';

// Read at request time, after ConfigModule has loaded .env into process.env.
const authLimit = () => Number(process.env.AUTH_THROTTLE_LIMIT ?? 5);
const STRICT = { default: { limit: authLimit, ttl: 60_000 } };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly demo: DemoPolicy,
  ) {}

  @Public()
  @Throttle(STRICT)
  @Post('register')
  @ApiOperation({
    summary:
      'Self-register as DEVELOPER (only if ALLOW_REGISTRATION=true); signs in',
  })
  @ApiResponse({ status: 201, type: UserResponseDto })
  @ApiResponse({ status: 403, description: 'Registration disabled' })
  @ApiResponse({ status: 409, description: 'Email already registered' })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.register(dto, meta(req)));
  }

  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(HttpStatus.OK) // signing in creates nothing
  @ApiOperation({
    summary: 'Sign in; sets HttpOnly access_token and refresh_token cookies',
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  @ApiResponse({ status: 429, description: 'Too many attempts' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.login(dto, meta(req)));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate the refresh token and issue a new access token',
  })
  @ApiOkResponse({ type: UserResponseDto })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return this.respond(
        res,
        await this.auth.refresh(readRefreshCookie(req), meta(req)),
      );
    } catch (error) {
      clearAuthCookies(res, this.secureCookies); // a failed refresh ends the browser session
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke this session and clear the cookies' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readRefreshCookie(req), meta(req));
    clearAuthCookies(res, this.secureCookies);
  }

  @Get('me')
  @ApiCookieAuth('access_token')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in user' })
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private get secureCookies(): boolean {
    return this.config.get('NODE_ENV', { infer: true }) === NodeEnv.Production;
  }

  private respond(
    res: Response,
    session: Session,
  ): UserResponseDto & { readOnly: boolean } {
    setAuthCookies(res, {
      accessToken: session.accessToken,
      accessTtlSeconds: this.config.get('JWT_ACCESS_TTL_SECONDS', {
        infer: true,
      }),
      refreshToken: session.refreshToken.cookieValue,
      refreshExpiresAt: session.refreshToken.expiresAt,
      secure: this.secureCookies,
    });
    // Tokens travel only in HttpOnly cookies, never in the body.
    return Object.assign(session.user, {
      readOnly: this.demo.isReadOnly(session.user.email),
    });
  }
}

function meta(req: Request): SessionMeta {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[
    REFRESH_COOKIE
  ];
  return typeof value === 'string' ? value : undefined;
}
