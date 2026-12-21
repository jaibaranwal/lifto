import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/errors.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues[0]?.message ?? 'Invalid request input',
        details: err.issues,
      },
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    res.status(status).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  const mongoErr = err as { code?: number; name?: string; message?: string };
  if (mongoErr?.code === 11000) {
    res.status(409).json({
      error: {
        code: 'DUPLICATE_RECORD',
        message: 'A matching record already exists',
      },
    });
    return;
  }

  if (mongoErr?.name === 'ValidationError') {
    res.status(400).json({
      error: {
        code: 'SCHEMA_VALIDATION_ERROR',
        message: mongoErr.message ?? 'Validation failed',
      },
    });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled backend error');
  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
