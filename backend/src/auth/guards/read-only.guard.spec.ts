import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ReadOnlyGuard } from './read-only.guard.js';

const ctx = (method: string, user?: { readOnly: boolean }) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ method, user }) }),
  }) as unknown as ExecutionContext;

describe('ReadOnlyGuard', () => {
  const guard = new ReadOnlyGuard();

  it.each(['GET', 'HEAD', 'OPTIONS'])('lets a demo account %s', (m) => {
    expect(guard.canActivate(ctx(m, { readOnly: true }))).toBe(true);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])(
    'refuses %s from a demo account',
    (m) => {
      expect(() => guard.canActivate(ctx(m, { readOnly: true }))).toThrow(
        ForbiddenException,
      );
    },
  );

  it('never affects normal accounts or public routes', () => {
    expect(guard.canActivate(ctx('POST', { readOnly: false }))).toBe(true);
    expect(guard.canActivate(ctx('POST', undefined))).toBe(true); // login, refresh, logout
  });
});
