export interface FieldError {
  path: string;
  message: string;
}

/** Base class for all errors that are safe to show to API clients. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly detail?: string,
    readonly errors?: FieldError[],
  ) {
    super(detail ?? title);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(errors: FieldError[], detail = 'The request contains invalid data.') {
    super(400, 'VALIDATION_ERROR', 'Validation failed', detail, errors);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(detail = 'Authentication is required.') {
    super(401, 'UNAUTHENTICATED', 'Unauthenticated', detail);
  }
}

export class ForbiddenError extends AppError {
  constructor(detail = 'You do not have permission to perform this action.', code = 'FORBIDDEN') {
    super(403, code, 'Forbidden', detail);
  }
}

/** Also used for resources that exist in another household, so their existence is not revealed. */
export class NotFoundError extends AppError {
  constructor(detail = 'The requested resource was not found.') {
    super(404, 'NOT_FOUND', 'Not found', detail);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, detail: string) {
    super(409, code, 'Conflict', detail);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(detail = 'Too many requests. Please try again later.') {
    super(429, 'RATE_LIMITED', 'Too many requests', detail);
  }
}
