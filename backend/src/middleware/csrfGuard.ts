import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';

export function csrfGuard(req: Request, _res: Response, next: NextFunction): void {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'lifto-spa') {
    throw new ForbiddenError('Missing required X-Requested-With header', 'CSRF_HEADER_MISSING');
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const allowedOrigin = new URL(env.CLIENT_URL).origin;

  if (origin && origin !== allowedOrigin) {
    throw new ForbiddenError('Disallowed request origin', 'CSRF_ORIGIN_BLOCKED');
  }
  if (!origin && referer) {
    try {
      if (new URL(referer).origin !== allowedOrigin) {
        throw new ForbiddenError('Disallowed request referer', 'CSRF_REFERER_BLOCKED');
      }
    } catch (e) {
      if (e instanceof ForbiddenError) throw e;
      throw new ForbiddenError('Malformed referer header', 'CSRF_REFERER_INVALID');
    }
  }

  next();
}
