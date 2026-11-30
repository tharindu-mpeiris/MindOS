import { z } from 'zod';

/** Standard cursor/offset pagination query. */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.infer<typeof paginationSchema>;

/** Uniform paginated envelope returned by list endpoints. */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** Uniform API error shape (mirrors the Nest exception filter output). */
export interface ApiError {
  statusCode: number;
  error: string;
  message: string | string[];
  path?: string;
  timestamp?: string;
  /** Structured context from a typed domain error (e.g. the conflicting id). */
  details?: Record<string, unknown>;
  /**
   * OpenTelemetry trace id for this request. Lets a user-reported failure be
   * looked up directly in Jaeger. Absent when tracing is disabled.
   */
  traceId?: string;
}

export type ISODateString = string;
