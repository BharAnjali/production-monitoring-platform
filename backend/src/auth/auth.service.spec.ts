import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { UserRole } from '../users/user.entity.js';
import type { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import type { PasswordService } from './password.service.js';
import type { TokenService } from './token.service.js';

function setup(opts: { registration?: boolean } = {}) {
  const users = {
    findByEmailWithPassword: vi.fn(),
    recordLogin: vi.fn(),
    create: vi.fn(),
    findActiveById: vi.fn(),
  };
  const passwords = { verify: vi.fn() };
  const tokens = {
    signAccessToken: vi.fn().mockResolvedValue('access'),
    issueRefreshToken: vi
      .fn()
      .mockResolvedValue({ cookieValue: 'r', expiresAt: new Date() }),
    rotate: vi.fn(),
    revoke: vi.fn(),
  };
  const audit = { record: vi.fn() };
  const config = { get: () => opts.registration ?? true };
  const svc = new AuthService(
    users as unknown as UsersService,
    passwords as unknown as PasswordService,
    tokens as unknown as TokenService,
    audit as unknown as AuditLogsService,
    config as unknown as ConfigService<EnvironmentVariables, true>,
  );
  return { svc, users, passwords, tokens, audit };
}

const activeUser = {
  id: 1,
  email: 'a@b.c',
  fullName: 'A',
  role: UserRole.Developer,
  isActive: true,
  passwordHash: 'hash',
  lastLoginAt: null,
  createdAt: new Date(),
};

describe('AuthService', () => {
  describe('login', () => {
    it('still runs the password check when the email is unknown (timing-safe)', async () => {
      const { svc, users, passwords } = setup();
      users.findByEmailWithPassword.mockResolvedValue(null);
      passwords.verify.mockResolvedValue(false);
      await expect(
        svc.login({ email: 'x@y.z', password: 'p' }, {}),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
      expect(passwords.verify).toHaveBeenCalledWith('p', undefined);
    });

    it('rejects an inactive user even with the right password, with the same message', async () => {
      const { svc, users, passwords, tokens } = setup();
      users.findByEmailWithPassword.mockResolvedValue({
        ...activeUser,
        isActive: false,
      });
      passwords.verify.mockResolvedValue(true);
      await expect(
        svc.login({ email: 'a@b.c', password: 'p' }, {}),
      ).rejects.toThrow('Invalid email or password');
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
    });

    it('issues both tokens and audits a successful login', async () => {
      const { svc, users, passwords, audit } = setup();
      users.findByEmailWithPassword.mockResolvedValue({ ...activeUser });
      users.recordLogin.mockResolvedValue(new Date());
      passwords.verify.mockResolvedValue(true);
      const session = await svc.login(
        { email: 'a@b.c', password: 'p' },
        { ip: '1.2.3.4' },
      );
      expect(session.accessToken).toBe('access');
      expect(session.refreshToken.cookieValue).toBe('r');
      expect(session.user).not.toHaveProperty('passwordHash');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_LOGIN', ipAddress: '1.2.3.4' }),
      );
    });
  });

  describe('register', () => {
    it('403 when registration is disabled', async () => {
      const { svc, users } = setup({ registration: false });
      await expect(
        svc.register(
          { email: 'a@b.c', fullName: 'A', password: 'Abcdefgh12' },
          {},
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(users.create).not.toHaveBeenCalled();
    });

    it('always creates a DEVELOPER', async () => {
      const { svc, users } = setup();
      users.create.mockResolvedValue({ ...activeUser });
      users.recordLogin.mockResolvedValue(new Date());
      await svc.register(
        { email: 'a@b.c', fullName: 'A', password: 'Abcdefgh12' },
        {},
      );
      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: UserRole.Developer }),
        expect.anything(),
      );
    });
  });

  describe('refresh', () => {
    it('401 and audit entry when token reuse is detected', async () => {
      const { svc, tokens, audit } = setup();
      tokens.rotate.mockResolvedValue({ kind: 'reuse-detected', userId: 9 });
      await expect(svc.refresh('id.secret', {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          entityId: 9,
        }),
      );
    });

    it('401 when the user was deactivated since the token was issued', async () => {
      const { svc, tokens, users } = setup();
      tokens.rotate.mockResolvedValue({
        kind: 'rotated',
        userId: 1,
        token: { cookieValue: 'n', expiresAt: new Date() },
      });
      users.findActiveById.mockResolvedValue(null);
      await expect(svc.refresh('id.secret', {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('401 without a cookie', async () => {
      const { svc } = setup();
      await expect(svc.refresh(undefined, {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });
});
