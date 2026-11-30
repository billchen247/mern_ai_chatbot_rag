import { Types } from 'mongoose';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);

/** Parse an id param; malformed ids are reported as 404 (never leak existence). */
export function oid(id: unknown, what = 'Resource'): Types.ObjectId {
  if (typeof id !== 'string' || !Types.ObjectId.isValid(id) || String(new Types.ObjectId(id)) !== id) {
    throw notFound(what);
  }
  return new Types.ObjectId(id);
}

const SENSITIVE = /(authorization|cookie|api[-_]?key|password|token|secret)/i;
export const logger = {
  info: (msg: string, meta?: Record<string, unknown>) => console.log(`[info] ${msg}`, redact(meta)),
  warn: (msg: string, meta?: Record<string, unknown>) => console.warn(`[warn] ${msg}`, redact(meta)),
  error: (msg: string, meta?: Record<string, unknown>) => console.error(`[error] ${msg}`, redact(meta)),
};
function redact(meta?: Record<string, unknown>) {
  if (!meta) return '';
  return Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : v]));
}
