import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { context, trace } from '@opentelemetry/api';
import type { ApiError } from '@mindos/shared';
import { isDomainError } from '../errors/domain-error';

/**
 * Global filter that normalizes every thrown error into the shared `ApiError`
 * shape, so clients get one predictable envelope and internal details never
 * leak in production.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttp = exception instanceof HttpException;
    // Domain errors carry their own code + status so `domain/` and
    // `application/` never import Nest. Without this branch they fall through
    // to a generic 500 and the typed-error contract is decorative.
    const isDomain = !isHttp && isDomainError(exception);

    const status = isHttp
      ? exception.getStatus()
      : isDomain
        ? exception.status
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let message: string | string[] = 'Internal server error';
    let error = 'InternalServerError';
    let details: Record<string, unknown> | undefined;

    if (isDomain) {
      message = exception.message;
      error = exception.code;
      details = exception.details;
      // 5xx domain errors are still real failures worth a stack trace.
      if (status >= 500) {
        this.logger.error(`${exception.code}: ${exception.message}`);
      } else {
        this.logger.warn(`${exception.code}: ${exception.message}`);
      }
    } else if (isHttp) {
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        error = (body.error as string) ?? exception.name;
      }
    } else if (exception instanceof Error) {
      // Log the real error server-side, but don't expose it to the client.
      this.logger.error(exception.message, exception.stack);
    }

    // Returning the trace id turns "it broke" into a direct link to the trace.
    // Costs nothing and saves a great deal of debugging.
    const traceId = trace
      .getSpan(context.active())
      ?.spanContext().traceId;

    const payload: ApiError = {
      statusCode: status,
      error,
      message,
      ...(details ? { details } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
      ...(traceId && traceId !== '00000000000000000000000000000000'
        ? { traceId }
        : {}),
    };

    response.status(status).json(payload);
  }
}
