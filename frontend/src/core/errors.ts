/**
 * One error shape for the whole client.
 *
 * Anything a screen catches is an `AppError`, so a screen can tell "the server said no"
 * from "the network is down" without inspecting a `Response`.
 */
export class AppError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, code: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

/** The server answered, and the answer was an error. */
export class ApiError extends AppError {
  readonly status: number;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message, code, details);
    this.status = status;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }

  /** A conflict the person can resolve by changing something, such as a taken username. */
  get isConflict(): boolean {
    return this.status === 409 || this.status === 422;
  }
}

/** The request never reached the server. */
export class NetworkError extends AppError {
  constructor(message = 'Cannot reach the server') {
    super(message, 'network_error');
  }
}

/** The request reached the server and the server never answered in time. */
export class RequestTimeoutError extends AppError {
  constructor(message = 'The server took too long to answer') {
    super(message, 'timeout');
  }
}

/** A form's own rules refused the value before anything was sent. */
export class ValidationError extends AppError {
  readonly fields: Record<string, string>;

  constructor(fields: Record<string, string>, message = 'Please check the highlighted fields') {
    super(message, 'validation_error', fields);
    this.fields = fields;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * The sentence to show for a failure.
 *
 * A server's own message is the most useful thing to show, because it is written for the
 * person who hit it ("That username is taken"). Anything else - a dead network, a bug in a
 * screen - gets the screen's fallback text instead of an internal string.
 */
export function errorMessage(
  error: unknown,
  t: (key: string) => string,
  fallbackKey = 'common.error',
): string {
  if (error instanceof AppError && error.message) return error.message;
  return t(fallbackKey);
}
