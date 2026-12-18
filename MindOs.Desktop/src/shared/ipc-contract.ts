/**
 * The IPC contract between the main process, the preload bridge and the renderers.
 *
 * One source for channel names and payload shapes. The main process validates every payload
 * with these schemas before acting on it, and checks the sender is one of its own windows.
 */
import { z } from 'zod';
import { ACTION_NAMES, DIRECTIONS, PLACES } from './desktop-protocol';

export { INVOKE, PUSH, SEND } from './ipc-channels';

/**
 * Backend paths a renderer may call through the main process, with their methods.
 *
 * Anything else is refused, so a compromised renderer can't use the session for other calls.
 */
export const API_ROUTES = [
  { method: 'GET', path: /^\/api\/auth\/providers$/ },
  { method: 'GET', path: /^\/api\/auth\/me$/ },
  { method: 'GET', path: /^\/api\/ai\/settings$/ },
  { method: 'PUT', path: /^\/api\/ai\/settings$/ },
  { method: 'POST', path: /^\/api\/ai\/models$/ },
  { method: 'GET', path: /^\/api\/voice\/availability$/ },
  { method: 'GET', path: /^\/api\/voice\/preferences$/ },
  { method: 'PUT', path: /^\/api\/voice\/preferences$/ },
  { method: 'POST', path: /^\/api\/voice\/sessions$/ },
  { method: 'POST', path: /^\/api\/voice\/guest-sessions$/ },
  { method: 'POST', path: /^\/api\/voice\/sessions\/[0-9a-f-]{36}\/(active|end|claim)$/ },
] as const;

export const apiRequestSchema = z.strictObject({
  method: z.enum(['GET', 'POST', 'PUT']),
  path: z.string().max(200),
  body: z.unknown().optional(),
});
/** A backend call made on a renderer's behalf. */
export type ApiRequest = z.infer<typeof apiRequestSchema>;

/** The backend's answer, as the renderer sees it. */
export interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
}

/** Whether a request is on the allowlist. */
export function isAllowedApiRequest(request: ApiRequest): boolean {
  return API_ROUTES.some((route) => route.method === request.method && route.path.test(request.path));
}

export const dialogOpenSchema = z.strictObject({
  dialog: z.enum(['sign-in', 'model-config']),
  reason: z.string().max(80).optional(),
});
/** Which dialog to open, and why. */
export type DialogOpen = z.infer<typeof dialogOpenSchema>;

export const authStartSchema = z.strictObject({ provider: z.enum(['google', 'microsoft']) });

export const dragMoveSchema = z.strictObject({ dx: z.number().finite(), dy: z.number().finite() });
export const hitTestSchema = z.strictObject({ inside: z.boolean() });
export const bubbleSchema = z.strictObject({
  open: z.boolean(),
  width: z.number().int().min(0).max(480),
  height: z.number().int().min(0).max(360),
});
export const conversationSchema = z.strictObject({ active: z.boolean() });
export const moveSchema = z.strictObject({
  place: z.enum(PLACES).optional(),
  direction: z.enum(DIRECTIONS).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
});

/** What the renderers know about the signed-in user. Tokens never leave the main process. */
export interface AuthState {
  readonly signedIn: boolean;
  readonly userName?: string;
}

/** How a sign-in attempt ended. */
export interface SignInEnded {
  readonly outcome: 'signed-in' | 'cancelled' | 'failed';
  readonly message?: string;
}

/** Where the robot sits inside its (fit-to-content) surface. */
export interface RobotLayout {
  readonly anchor: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
}

/** How the robot is walking: which way it faces and its speed in pixels per second. */
export interface RobotWalk {
  readonly facing: 'left' | 'right';
  readonly speed: number;
}

/** Right-click menu choices, forwarded to the robot's access gate. */
export const MENU_ACTIONS = ['talk', ...ACTION_NAMES] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];
