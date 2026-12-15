import type { UserRole } from '../users/user.entity.js';

/** The user attached to each authenticated request (fresh from the database). */
export type AuthUser = {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  /** Public demo account: may read everything, change nothing. */
  readOnly: boolean;
};

export type AccessTokenPayload = { sub: number };

export type SessionMeta = { ip?: string | null; userAgent?: string | null };
