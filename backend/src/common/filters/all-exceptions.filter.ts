import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { isDuplicateEntryError, isLockConflictError } from '../db-errors.js';

export type ErrorResponse = {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
};

/**
 * One error shape for the whole API. Database and unexpected errors are logged
 * in full but answered generically, so SQL and stack traces never reach clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      message =
        typeof body === 'string'
          ? body
          : ((body as { message?: string | string[] }).message ??
            exception.message);
    } else if (isDuplicateEntryError(exception)) {
      status = HttpStatus.CONFLICT;
      message = 'Resource already exists';
    } else if (isLockConflictError(exception)) {
      status = HttpStatus.CONFLICT;
      message = 'The record was changed by another request. Please retry.';
      this.logger.warn('Database lock conflict', { path: req.originalUrl });
    } else {
      this.logger.error('Unhandled error', {
        method: req.method,
        path: req.originalUrl,
        error:
          exception instanceof Error ? exception.message : String(exception),
        stack: exception instanceof Error ? exception.stack : undefined,
      });
    }

    const payload: ErrorResponse = {
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      path: req.originalUrl,
      timestamp: new Date().toISOString(),
    };
    res.status(status).json(payload);
  }
}
