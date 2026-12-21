export class DomainError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'DomainError';
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Record not found') {
    super('NOT_FOUND', message);
  }
}

export class ValidationError extends DomainError {
  constructor(message = 'Invalid data') {
    super('VALIDATION_ERROR', message);
  }
}

export class StorageQuotaError extends DomainError {
  constructor(
    message = 'Browser storage is full. Export a ZIP backup and remove unneeded files before adding more.'
  ) {
    super('STORAGE_QUOTA_EXCEEDED', message);
  }
}

export class ConflictError extends DomainError {
  constructor(message = 'Record conflict') {
    super('CONFLICT', message);
  }
}

export function isQuotaExceeded(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED';
  }
  return err instanceof Error && err.name === 'QuotaExceededError';
}
