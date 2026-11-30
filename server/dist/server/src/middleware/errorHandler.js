import multer from 'multer';
import { ZodError } from 'zod';
import { AppError, logger } from '../utils/errors';
export const apiNotFound = (req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found` } });
};
export const errorHandler = (err, _req, res, next) => {
    if (res.headersSent)
        return next(err);
    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Something went wrong';
    if (err instanceof AppError) {
        ({ status, code, message } = { status: err.status, code: err.code, message: err.message });
    }
    else if (err instanceof ZodError) {
        status = 400;
        code = 'VALIDATION_ERROR';
        message = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    }
    else if (err instanceof multer.MulterError) {
        status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        code = err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR';
        message =
            err.code === 'LIMIT_FILE_SIZE'
                ? 'File exceeds the 10 MB limit'
                : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
                    ? 'Too many files (maximum 10 per upload)'
                    : 'Invalid upload';
    }
    else if (err?.type === 'entity.parse.failed') {
        status = 400;
        code = 'VALIDATION_ERROR';
        message = 'Malformed JSON body';
    }
    else {
        logger.error('Unhandled error', { name: err?.name, message: err?.message });
    }
    res.status(status).json({ error: { code, message } });
};
