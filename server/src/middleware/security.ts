import crypto from 'node:crypto';
import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Config } from '../config/env';
import type { AuthService, IssuedSession } from '../services/authService';
import { AppError } from '../utils/errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export const COOKIES = { access: 'access_token', refresh: 'refresh_token', csrf: 'csrf_token' } as const;

export function setAuthCookies(res: Response, cfg: Config, s: IssuedSession) {
  const base: CookieOptions = { sameSite: 'lax', secure: cfg.cookieSecure };
  res.cookie(COOKIES.access, s.accessToken, { ...base, httpOnly: true, path: '/', maxAge: cfg.accessTtlSec * 1000 });
  res.cookie(COOKIES.refresh, s.refreshToken, { ...base, httpOnly: true, path: '/api/v1/auth', maxAge: cfg.refreshTtlSec * 1000 });
  res.cookie(COOKIES.csrf, s.csrfToken, { ...base, httpOnly: false, path: '/', maxAge: cfg.refreshTtlSec * 1000 });
}

export function clearAuthCookies(res: Response, cfg: Config) {
  const base: CookieOptions = { sameSite: 'lax', secure: cfg.cookieSecure };
  res.clearCookie(COOKIES.access, { ...base, httpOnly: true, path: '/' });
  res.clearCookie(COOKIES.refresh, { ...base, httpOnly: true, path: '/api/v1/auth' });
  res.clearCookie(COOKIES.csrf, { ...base, path: '/' });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestOrigin(req: Request): string | undefined {
  const origin = req.get('origin');
  if (origin) return origin.replace(/\/$/, '');
  const referer = req.get('referer');
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * CSRF protection for state-changing requests: trusted Origin + double-submit token
 * (X-CSRF-Token header must equal the csrf_token cookie). CORS is not relied upon.
 * `tokenRequired=false` is used for login/register (no session cookie exists yet): origin check only.
 */
export function csrfProtection(cfg: Config, tokenRequired = true): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = requestOrigin(req);
    if (origin ? !cfg.trustedOrigins.includes(origin) : tokenRequired) {
      return next(new AppError(403, 'CSRF_ORIGIN', 'Request origin is not allowed'));
    }
    if (tokenRequired) {
      const header = req.get('x-csrf-token');
      const cookie = req.cookies?.[COOKIES.csrf];
      const ok =
        typeof header === 'string' &&
        typeof cookie === 'string' &&
        header.length === cookie.length &&
        crypto.timingSafeEqual(Buffer.from(header), Buffer.from(cookie));
      if (!ok) return next(new AppError(403, 'CSRF_TOKEN', 'Missing or invalid CSRF token'));
    }
    next();
  };
}

export function requireAuth(auth: AuthService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIES.access];
    if (!token) return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    try {
      req.userId = auth.verifyAccess(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function authRateLimit(cfg: Config): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: cfg.rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.')),
  });
}
