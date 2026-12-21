import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { BadRequestError } from '../utils/errors.js';

export function assertNoMongoOperators(value: unknown, path = ''): void {
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoMongoOperators(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        throw new BadRequestError(`Prohibited key "${key}" in input`, 'INVALID_INPUT_KEY');
      }
      assertNoMongoOperators(nested, path ? `${path}.${key}` : key);
    }
  }
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    assertNoMongoOperators(req.body);
    req.body = schema.parse(req.body);
    next();
  };
}
