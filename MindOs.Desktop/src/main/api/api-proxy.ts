/**
 * Calls the backend on a renderer's behalf, so tokens never reach a renderer.
 *
 * Only allow-listed routes are forwarded. The session's bearer token and this installation's
 * device id are added here; a 401 triggers one refresh and one retry.
 */
import { type ApiRequest, type ApiResponse, isAllowedApiRequest } from '../../shared/ipc-contract';
import type { AuthSession } from '../auth/auth-session';
import { API_BASE_URL } from '../config';
import { deviceId } from '../platform/device-id';

/** Forwards renderer requests to the backend. */
export class ApiProxy {
  constructor(private readonly auth: AuthSession) {}

  /**
   * Forward one request.
   *
   * @param request - A validated request from a renderer.
   * @returns The status and parsed body. Network failures become status 0, never a throw.
   */
  async request(request: ApiRequest): Promise<ApiResponse> {
    if (!isAllowedApiRequest(request)) {
      return { status: 403, body: { code: 'desktop.route_not_allowed', detail: 'Not allowed.' } };
    }
    let response = await this.send(request, await this.auth.validAccessToken());
    if (response.status === 401 && (await this.auth.refreshAfterRejection())) {
      response = await this.send(request, await this.auth.validAccessToken());
    }
    return response;
  }

  private async send(request: ApiRequest, token: string | undefined): Promise<ApiResponse> {
    const headers: Record<string, string> = { 'X-Device-Id': await deviceId() };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(`${API_BASE_URL}${request.path}`, {
        method: request.method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
    } catch {
      return {
        status: 0,
        body: { code: 'desktop.offline', detail: "Can't reach MindOS. Check your connection." },
      };
    }
  }
}
