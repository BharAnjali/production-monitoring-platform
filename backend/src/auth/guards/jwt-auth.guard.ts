import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator.js';
import { UsersService } from '../../users/users.service.js';
import { ACCESS_COOKIE } from '../auth-cookies.js';
import { DemoPolicy } from '../demo-policy.js';
import type { AuthUser } from '../auth.types.js';
import { TokenService } from '../token.service.js';

/**
 * Global guard: every route needs a valid access token unless marked @Public().
 * The token only proves identity; the user (role, active flag) is reloaded
 * from MySQL on every request so changes apply immediately.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
    private readonly demo: DemoPolicy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('Authentication required');

    const userId = await this.tokens.verifyAccessToken(token);
    const user = await this.users.findActiveById(userId);
    if (!user) throw new UnauthorizedException('Invalid or expired session');

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      readOnly: this.demo.isReadOnly(user.email),
    };
    return true;
  }
}

function extractToken(req: Request): string | undefined {
  const cookie = (req.cookies as Record<string, unknown> | undefined)?.[
    ACCESS_COOKIE
  ];
  if (typeof cookie === 'string' && cookie) return cookie;
  const [scheme, value] = (req.headers.authorization ?? '').split(' ');
  return scheme === 'Bearer' && value ? value : undefined;
}
