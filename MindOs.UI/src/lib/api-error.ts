/**
 * A failure the API reported as RFC 9457 problem details.
 *
 * Carries the server's stable `code` because that is what callers branch on.
 * The `title` is prose and may be reworded; the code is a contract.
 */
export class ApiError extends Error {
  /** HTTP status. */
  readonly status: number;

  /** Stable error code, such as `identity.session_idle_timeout`. */
  readonly code: string;

  /*
    Fields declared and assigned rather than written as constructor parameter
    properties: those emit runtime assignments, which `erasableSyntaxOnly`
    forbids so the file stays valid for a type-stripping runtime.
  */
  constructor(status: number, code: string, message: string) {
    super(message);

    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }

  /** Whether the request failed because the caller is not authenticated. */
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

/** The subset of problem details this client reads. */
interface ProblemDetails {
  readonly title?: string;
  readonly status?: number;
  readonly code?: string;
}

/**
 * Builds an {@link ApiError} from a failed response.
 *
 * A body that is not problem details — a proxy error page, an empty 502 — still
 * has to produce a usable error, so the status text is the fallback rather than
 * letting a parse failure mask the original one.
 */
export async function toApiError(response: Response): Promise<ApiError> {
  const problem = await readProblemDetails(response);

  // statusText can legitimately be empty — HTTP/2 does not send a reason
  // phrase — so the generic message is the fallback for an empty string, not
  // just for a missing one.
  const message =
    problem?.title ??
    (response.statusText === '' ? 'The request could not be completed.' : response.statusText);

  return new ApiError(
    response.status,
    problem?.code ?? `http.${String(response.status)}`,
    message,
  );
}

async function readProblemDetails(response: Response): Promise<ProblemDetails | null> {
  try {
    return (await response.json()) as ProblemDetails;
  } catch {
    // Not problem details — a proxy error page, or an empty body. The status
    // is still the useful part, so this is not worth reporting.
    return null;
  }
}
