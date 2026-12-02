/**
 * Typed backend calls for renderers. Requests go through the main process (which adds the
 * session), so a renderer never holds a token.
 */
import type { ApiRequest } from '../../shared/ipc-contract';

/** A backend error, from its RFC 9457 ProblemDetails body. */
export interface ApiError {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

/** A call's outcome: data, or an error the UI can show. */
export type ApiResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: ApiError };

/**
 * Call the backend.
 *
 * @param method - HTTP method.
 * @param path - An allow-listed path, such as `/api/ai/settings`.
 * @param body - JSON body, if any.
 * @returns The parsed body on 2xx, otherwise the ProblemDetails as an `ApiError`.
 */
export async function api<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<ApiResult<T>> {
  const response = await window.mindos.api(body === undefined ? { method, path } : { method, path, body });
  if (response.status >= 200 && response.status < 300) return { ok: true, data: response.body as T };
  return { ok: false, error: toError(response.status, response.body) };
}

function toError(status: number, body: unknown): ApiError {
  const problem = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  return {
    status,
    code: typeof problem.code === 'string' ? problem.code : 'unknown',
    message:
      typeof problem.detail === 'string' ? problem.detail : 'Something went wrong. Try again.',
  };
}
