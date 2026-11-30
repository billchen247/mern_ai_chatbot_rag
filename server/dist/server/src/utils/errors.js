import { Types } from 'mongoose';
export class AppError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
/** Parse an id param; malformed ids are reported as 404 (never leak existence). */
export function oid(id, what = 'Resource') {
    if (typeof id !== 'string' || !Types.ObjectId.isValid(id) || String(new Types.ObjectId(id)) !== id) {
        throw notFound(what);
    }
    return new Types.ObjectId(id);
}
const SENSITIVE = /(authorization|cookie|api[-_]?key|password|token|secret)/i;
export const logger = {
    info: (msg, meta) => console.log(`[info] ${msg}`, redact(meta)),
    warn: (msg, meta) => console.warn(`[warn] ${msg}`, redact(meta)),
    error: (msg, meta) => console.error(`[error] ${msg}`, redact(meta)),
};
function redact(meta) {
    if (!meta)
        return '';
    return Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : v]));
}
