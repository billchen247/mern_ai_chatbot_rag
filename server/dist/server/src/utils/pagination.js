import { z } from 'zod';
import { AppError } from './errors';
export const pageQuery = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    cursor: z.string().max(200).optional(),
});
export function encodeCursor(obj) {
    return Buffer.from(JSON.stringify(obj)).toString('base64url');
}
export function decodeCursor(cursor) {
    try {
        const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (v && typeof v === 'object')
            return v;
    }
    catch {
        /* fallthrough */
    }
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid pagination cursor');
}
