import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../users/user.entity.js';
import { RolesGuard } from './roles.guard.js';

const ctx = (user?: { role: UserRole }) =>
  ({
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);
  const requireRoles = (roles?: UserRole[]) =>
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(roles);

  it('allows any signed-in user when the route declares no roles', () => {
    requireRoles(undefined);
    expect(guard.canActivate(ctx({ role: UserRole.Developer }))).toBe(true);
  });

  it('allows a user with a required role', () => {
    requireRoles([UserRole.Admin]);
    expect(guard.canActivate(ctx({ role: UserRole.Admin }))).toBe(true);
  });

  it('403 for a user without the required role', () => {
    requireRoles([UserRole.Admin]);
    expect(() => guard.canActivate(ctx({ role: UserRole.Developer }))).toThrow(
      ForbiddenException,
    );
  });

  it('403 when no user is attached', () => {
    requireRoles([UserRole.Admin]);
    expect(() => guard.canActivate(ctx(undefined))).toThrow(ForbiddenException);
  });
});
