import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Config } from '../config/env';
import { RefreshSession, User } from '../models';
import { AppError, logger } from '../utils/errors';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export interface IssuedSession {
  userId: string;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

export class AuthService {
  private dummyHash?: Promise<string>;
  constructor(private cfg: Config) {}

  // ---- tokens
  signAccess(userId: string): string {
    return jwt.sign({ typ: 'access' }, this.cfg.jwtAccessSecret, { subject: userId, expiresIn: this.cfg.accessTtlSec, algorithm: 'HS256' });
  }

  verifyAccess(token: string): string {
    try {
      const p = jwt.verify(token, this.cfg.jwtAccessSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      if (p.typ !== 'access' || !p.sub) throw new Error('bad token');
      return p.sub;
    } catch (err) {
      const expired = err instanceof jwt.TokenExpiredError;
      throw new AppError(401, expired ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED', expired ? 'Access token expired' : 'Authentication required');
    }
  }

  private async issueRefresh(userId: string, familyId: string): Promise<string> {
    const jti = crypto.randomUUID();
    const token = jwt.sign({ typ: 'refresh', fam: familyId }, this.cfg.jwtRefreshSecret, {
      subject: userId,
      jwtid: jti,
      expiresIn: this.cfg.refreshTtlSec,
      algorithm: 'HS256',
    });
    await RefreshSession.create({
      userId,
      familyId,
      jti,
      tokenHash: sha256(token), // never store the raw token
      expiresAt: new Date(Date.now() + this.cfg.refreshTtlSec * 1000),
    });
    return token;
  }

  private bundle(userId: string, refreshToken: string): IssuedSession {
    return { userId, accessToken: this.signAccess(userId), refreshToken, csrfToken: crypto.randomBytes(32).toString('hex') };
  }

  // ---- accounts
  async register(email: string, password: string, name: string) {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    try {
      return await User.create({ email, name, passwordHash });
    } catch (err: any) {
      if (err?.code === 11000) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
      throw err;
    }
  }

  async authenticate(email: string, password: string) {
    const user = await User.findOne({ email: email.toLowerCase() });
    // Spend equal time when the user doesn't exist to avoid user enumeration by timing.
    this.dummyHash ??= argon2.hash('dummy-password', { type: argon2.argon2id });
    const ok = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), password).catch(() => false);
    if (!user || !ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    return user;
  }

  async startSession(userId: string): Promise<IssuedSession> {
    const familyId = crypto.randomUUID();
    return this.bundle(userId, await this.issueRefresh(userId, familyId));
  }

  /** Rotate a refresh token; reuse of a used/revoked token revokes the whole family. */
  async rotate(rawToken: string | undefined): Promise<IssuedSession> {
    const invalid = new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token');
    if (!rawToken) throw invalid;
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(rawToken, this.cfg.jwtRefreshSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    } catch {
      throw invalid;
    }
    if (payload.typ !== 'refresh' || !payload.jti || !payload.sub || !payload.fam) throw invalid;

    // Atomic claim: only one concurrent request can consume the token.
    const claimed = await RefreshSession.findOneAndUpdate(
      { jti: payload.jti, tokenHash: sha256(rawToken), usedAt: null, revokedAt: null },
      { usedAt: new Date(), revokedAt: new Date() },
    );
    if (!claimed) {
      const existing = await RefreshSession.findOne({ jti: payload.jti });
      if (existing) {
        await this.revokeFamily(existing.familyId);
        logger.warn('Refresh token reuse detected; session family revoked', { familyId: existing.familyId });
      }
      throw invalid;
    }
    const user = await User.findById(payload.sub).select('_id');
    if (!user) throw invalid;
    return this.bundle(payload.sub, await this.issueRefresh(payload.sub, payload.fam as string));
  }

  async revokeFamily(familyId: string) {
    await RefreshSession.updateMany({ familyId, revokedAt: null }, { revokedAt: new Date() });
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    const payload = jwt.decode(rawToken) as jwt.JwtPayload | null;
    if (payload?.fam && typeof payload.fam === 'string') {
      // Only revoke if the signature is valid (decode alone is untrusted).
      try {
        jwt.verify(rawToken, this.cfg.jwtRefreshSecret, { algorithms: ['HS256'], ignoreExpiration: true });
        await this.revokeFamily(payload.fam);
      } catch {
        /* ignore invalid tokens */
      }
    }
  }
}
