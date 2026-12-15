import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { DataSource, IsNull, Repository } from 'typeorm';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { AccessTokenPayload, SessionMeta } from './auth.types.js';
import { RefreshToken } from './refresh-token.entity.js';

/** A rotated token presented again within this window is a race, not theft. */
export const ROTATION_GRACE_MS = 30_000;

export type IssuedRefreshToken = { cookieValue: string; expiresAt: Date };

export type RefreshOutcome =
  | { kind: 'rotated'; userId: number; token: IssuedRefreshToken }
  | { kind: 'reuse-detected'; userId: number };

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly refreshTtlMs: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<EnvironmentVariables, true>,
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.refreshTtlMs =
      config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 86_400_000;
  }

  signAccessToken(userId: number): Promise<string> {
    const payload: AccessTokenPayload = { sub: userId };
    return this.jwt.signAsync(payload);
  }

  /** Returns the user id, or throws 401 for a missing, expired or forged token. */
  async verifyAccessToken(token: string): Promise<number> {
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      if (typeof payload.sub !== 'number') throw new Error('bad subject');
      return payload.sub;
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }
  }

  async issueRefreshToken(
    userId: number,
    meta: SessionMeta,
  ): Promise<IssuedRefreshToken> {
    const id = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTtlMs);
    await this.tokens.insert({
      id,
      userId,
      tokenHash: sha256(secret),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
      createdByIp: meta.ip ?? null,
    });
    return { cookieValue: `${id}.${secret}`, expiresAt };
  }

  /**
   * Spends a refresh token and issues its replacement (rotation).
   * Presenting an already-spent token outside the grace window means it was
   * copied by someone else: every session of that user is revoked.
   */
  async rotate(
    cookieValue: string,
    meta: SessionMeta,
  ): Promise<RefreshOutcome> {
    const parsed = parseCookieValue(cookieValue);
    if (!parsed) throw new UnauthorizedException('Invalid refresh token');

    const result = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshToken);
      // Row lock: two refreshes with the same token are serialized.
      const row = await repo.findOne({
        where: { id: parsed.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || !secretMatches(parsed.secret, row.tokenHash)) {
        throw new UnauthorizedException('Invalid refresh token');
      }
      if (row.revokedAt) {
        const rotatedRecently =
          row.replacedById !== null &&
          Date.now() - row.revokedAt.getTime() < ROTATION_GRACE_MS;
        if (rotatedRecently)
          throw new UnauthorizedException('Refresh token already rotated');
        // Revoke whatever is still live. If nothing was live, this is just an
        // old token (e.g. a device whose sessions were already revoked), not new theft.
        const { affected } = await repo.update(
          { userId: row.userId, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
        if (!affected) {
          throw new UnauthorizedException(
            'Session expired. Please sign in again.',
          );
        }
        return { kind: 'reuse-detected' as const, userId: row.userId };
      }
      if (row.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedException('Refresh token expired');
      }

      const id = randomUUID();
      const secret = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + this.refreshTtlMs);
      await repo.insert({
        id,
        userId: row.userId,
        tokenHash: sha256(secret),
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
        createdByIp: meta.ip ?? null,
      });
      await repo.update(
        { id: row.id },
        { revokedAt: new Date(), replacedById: id },
      );
      return {
        kind: 'rotated' as const,
        userId: row.userId,
        token: { cookieValue: `${id}.${secret}`, expiresAt },
      };
    });

    if (result.kind === 'reuse-detected') {
      this.logger.warn('Refresh token reuse detected; all sessions revoked', {
        userId: result.userId,
        ip: meta.ip,
      });
    }
    return result;
  }

  /** Logout: revokes this one session. Unknown or malformed values are ignored. */
  async revoke(cookieValue: string | undefined): Promise<number | null> {
    const parsed = cookieValue ? parseCookieValue(cookieValue) : null;
    if (!parsed) return null;
    const row = await this.tokens.findOneBy({ id: parsed.id });
    if (!row || !secretMatches(parsed.secret, row.tokenHash)) return null;
    await this.tokens.update(
      { id: row.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    return row.userId;
  }
}

function parseCookieValue(
  value: string,
): { id: string; secret: string } | null {
  const dot = value.indexOf('.');
  if (dot !== 36) return null; // UUID is 36 characters
  const id = value.slice(0, dot);
  const secret = value.slice(dot + 1);
  if (!/^[0-9a-f-]{36}$/.test(id) || secret.length < 32) return null;
  return { id, secret };
}

function secretMatches(secret: string, storedHash: string): boolean {
  const a = Buffer.from(sha256(secret), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
