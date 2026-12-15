import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
/** The refresh cookie is only sent to auth endpoints, never to the rest of the API. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function base(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict' };
}

export function setAuthCookies(
  res: Response,
  opts: {
    accessToken: string;
    accessTtlSeconds: number;
    refreshToken: string;
    refreshExpiresAt: Date;
    secure: boolean;
  },
) {
  res.cookie(ACCESS_COOKIE, opts.accessToken, {
    ...base(opts.secure),
    path: '/',
    maxAge: opts.accessTtlSeconds * 1000,
  });
  res.cookie(REFRESH_COOKIE, opts.refreshToken, {
    ...base(opts.secure),
    path: REFRESH_COOKIE_PATH,
    expires: opts.refreshExpiresAt,
  });
}

export function clearAuthCookies(res: Response, secure: boolean) {
  res.clearCookie(ACCESS_COOKIE, { ...base(secure), path: '/' });
  res.clearCookie(REFRESH_COOKIE, {
    ...base(secure),
    path: REFRESH_COOKIE_PATH,
  });
}
