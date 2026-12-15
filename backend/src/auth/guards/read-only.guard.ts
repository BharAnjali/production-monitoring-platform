import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../auth.types.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Runs after authentication. A read-only demo account may call any GET but
 * nothing that changes data. Public routes (login, refresh, logout) have no
 * user attached and are unaffected, so demo visitors can still sign in and out.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    if (req.user?.readOnly && !SAFE_METHODS.has(req.method)) {
      throw new ForbiddenException(
        'This is a read-only demo account. Changes are disabled.',
      );
    }
    return true;
  }
}
