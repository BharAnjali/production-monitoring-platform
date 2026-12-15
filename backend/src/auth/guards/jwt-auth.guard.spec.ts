import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../users/user.entity.js';
import type { UsersService } from '../../users/users.service.js';
import type { TokenService } from '../token.service.js';
import type { DemoPolicy } from '../demo-policy.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

function setup(isPublic = false) {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(isPublic);
  const tokens = { verifyAccessToken: vi.fn() };
  const users = { findActiveById: vi.fn() };
  const guard = new JwtAuthGuard(
    reflector,
    tokens as unknown as TokenService,
    users as unknown as UsersService,
    {
      isReadOnly: (email: string) => email === 'demo@x.y',
    } as unknown as DemoPolicy,
  );
  const req: Record<string, unknown> = { headers: {}, cookies: {} };
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { guard, tokens, users, req, ctx };
}

describe('JwtAuthGuard', () => {
  it('lets @Public() routes through without a token', async () => {
    const { guard, ctx, tokens } = setup(true);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(tokens.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('401 when no token is sent', async () => {
    const { guard, ctx } = setup();
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('reads the cookie, reloads the user and attaches it without the hash', async () => {
    const { guard, ctx, req, tokens, users } = setup();
    req.cookies = { access_token: 'jwt' };
    tokens.verifyAccessToken.mockResolvedValue(7);
    users.findActiveById.mockResolvedValue({
      id: 7,
      email: 'a@b.c',
      fullName: 'A',
      role: UserRole.Admin,
      passwordHash: 'x',
    });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(tokens.verifyAccessToken).toHaveBeenCalledWith('jwt');
    expect(req.user).toEqual({
      id: 7,
      email: 'a@b.c',
      fullName: 'A',
      role: UserRole.Admin,
      readOnly: false,
    });
  });

  it('marks configured demo accounts as read-only', async () => {
    const { guard, ctx, req, tokens, users } = setup();
    req.cookies = { access_token: 'jwt' };
    tokens.verifyAccessToken.mockResolvedValue(9);
    users.findActiveById.mockResolvedValue({
      id: 9,
      email: 'demo@x.y',
      fullName: 'Demo',
      role: UserRole.Developer,
    });
    await guard.canActivate(ctx);
    expect(req.user).toMatchObject({ readOnly: true });
  });

  it('accepts a Bearer header when there is no cookie', async () => {
    const { guard, ctx, req, tokens, users } = setup();
    req.headers = { authorization: 'Bearer abc' };
    tokens.verifyAccessToken.mockResolvedValue(1);
    users.findActiveById.mockResolvedValue({
      id: 1,
      email: 'e',
      fullName: 'f',
      role: UserRole.Developer,
    });
    await guard.canActivate(ctx);
    expect(tokens.verifyAccessToken).toHaveBeenCalledWith('abc');
  });

  it('401 when the user was deactivated or deleted after the token was issued', async () => {
    const { guard, ctx, req, tokens, users } = setup();
    req.cookies = { access_token: 'jwt' };
    tokens.verifyAccessToken.mockResolvedValue(7);
    users.findActiveById.mockResolvedValue(null);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
