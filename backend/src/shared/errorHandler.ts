import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import type { ProblemDetails } from '@finansii/shared';
import { AppError } from './errors';

const PROBLEM_TYPE_PREFIX = 'urn:finansii:problem:';

function send(res: Parameters<ErrorRequestHandler>[2], problem: ProblemDetails): void {
  res.status(problem.status).type('application/problem+json').json(problem);
}

export const notFoundHandler: RequestHandler = (req, res) => {
  send(res, {
    type: `${PROBLEM_TYPE_PREFIX}NOT_FOUND`,
    title: 'Not found',
    status: 404,
    code: 'NOT_FOUND',
    detail: 'The requested resource was not found.',
    requestId: req.id as string | undefined,
  });
};

/** Single place where errors become HTTP responses (RFC 7807). Never leaks internals. */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const requestId = req.id as string | undefined;

    if (error instanceof AppError) {
      send(res, {
        type: `${PROBLEM_TYPE_PREFIX}${error.code}`,
        title: error.title,
        status: error.status,
        code: error.code,
        ...(error.detail ? { detail: error.detail } : {}),
        ...(error.errors ? { errors: error.errors } : {}),
        ...(requestId ? { requestId } : {}),
      });
      return;
    }

    // body-parser errors (malformed JSON, payload too large) carry a status and a type.
    const parserError = error as { status?: number; type?: string } | null;
    if (parserError?.type === 'entity.parse.failed') {
      send(res, {
        type: `${PROBLEM_TYPE_PREFIX}MALFORMED_JSON`,
        title: 'Malformed JSON',
        status: 400,
        code: 'MALFORMED_JSON',
        detail: 'The request body is not valid JSON.',
        ...(requestId ? { requestId } : {}),
      });
      return;
    }
    if (parserError?.type === 'entity.too.large') {
      send(res, {
        type: `${PROBLEM_TYPE_PREFIX}PAYLOAD_TOO_LARGE`,
        title: 'Payload too large',
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        ...(requestId ? { requestId } : {}),
      });
      return;
    }

    logger.error({ err: error, requestId }, 'Unhandled error');
    send(res, {
      type: `${PROBLEM_TYPE_PREFIX}INTERNAL_ERROR`,
      title: 'Internal server error',
      status: 500,
      code: 'INTERNAL_ERROR',
      detail: 'An unexpected error occurred.',
      ...(requestId ? { requestId } : {}),
    });
  };
}
