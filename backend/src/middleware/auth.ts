import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export const ACCESS_COOKIE = 'telecloud_access';
export const REFRESH_COOKIE = 'telecloud_refresh';
export const CSRF_COOKIE = 'telecloud_csrf';

export interface AuthPayload {
  userId: string;
  email: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function signAccessToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, { expiresIn: '2h' });
}

export function signRefreshToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtRefreshSecret, { expiresIn: '14d' });
}

export function verifyAccessToken(token: string): AuthPayload {
  return jwt.verify(token, env.jwtAccessSecret) as AuthPayload;
}

export function verifyRefreshToken(token: string): AuthPayload {
  return jwt.verify(token, env.jwtRefreshSecret) as AuthPayload;
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  csrfToken: string
): void {
  const baseOptions = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
  };

  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions,
    maxAge: 2 * 60 * 60 * 1000,
  });

  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseOptions,
    maxAge: 14 * 24 * 60 * 60 * 1000,
  });

  // Double-submit CSRF cookie readable by SPA to mirror in X-CSRF-Token header
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 14 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  const opts = { path: '/', sameSite: 'lax' as const, secure: env.cookieSecure };
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, opts);
  res.clearCookie(CSRF_COOKIE, opts);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = req.cookies?.[ACCESS_COOKIE] as string | undefined;
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
  const token = cookieToken || bearerToken;

  if (!token) {
    return next(new AppError('Autenticación requerida.', 401, 'UNAUTHORIZED'));
  }

  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch {
    return next(new AppError('Sesión inválida o expirada.', 401, 'TOKEN_EXPIRED'));
  }
}

/**
 * Double-submit CSRF protection for authenticated cookie-based state-changing requests.
 */
export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  // If caller uses explicit Bearer token (e.g. API client / Swagger), skip cookie CSRF check
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }

  const cookieCsrf = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const headerCsrf = req.headers['x-csrf-token'] as string | undefined;

  if (!cookieCsrf || !headerCsrf || cookieCsrf !== headerCsrf) {
    return next(new AppError('Token CSRF inválido o ausente.', 403, 'CSRF_INVALID'));
  }

  return next();
}
