/**
 * The shape of `window.mindos`: everything a renderer can ask of the main process.
 *
 * Declared separately from the implementation so renderers can type-check against it without
 * importing Electron.
 */
import type { MoveTarget } from '../shared/desktop-protocol';
import type {
  ApiRequest,
  ApiResponse,
  AuthState,
  DialogOpen,
  MenuAction,
  RobotLayout,
  RobotWalk,
  SignInEnded,
} from '../shared/ipc-contract';

/** Removes a listener. */
export type Unsubscribe = () => void;

/** The bridge exposed to every renderer. */
export interface MindosBridge {
  /** Call an allow-listed backend route; the main process adds the session and refreshes it. */
  api(request: ApiRequest): Promise<ApiResponse>;
  /** This installation's stable device id (guest conversations are tied to it). */
  deviceId(): Promise<string>;
  readonly auth: {
    state(): Promise<AuthState>;
    /** Start a sign-in in the system browser; resolves once the browser has opened. */
    start(provider: 'google' | 'microsoft'): Promise<void>;
    cancel(): Promise<void>;
    signOut(): Promise<void>;
    onChanged(listener: (state: AuthState) => void): Unsubscribe;
    onSignInEnded(listener: (ended: SignInEnded) => void): Unsubscribe;
  };
  readonly dialogs: {
    /** Open a dialog. The main process refuses gated dialogs without a session. */
    open(request: DialogOpen): Promise<{ opened: boolean }>;
    closeSelf(): void;
  };
  readonly config: {
    saved(): void;
    onSaved(listener: () => void): Unsubscribe;
  };
  readonly robot: {
    dragStart(): void;
    dragMove(dx: number, dy: number): void;
    dragEnd(): void;
    setHitTest(inside: boolean): void;
    setBubble(open: boolean, width: number, height: number): void;
    openMenu(): void;
    hide(): void;
    /** Walk somewhere on the screen. */
    move(target: MoveTarget): void;
    onLayout(listener: (layout: RobotLayout) => void): Unsubscribe;
    /** Whether a conversation is running; the robot listens for its name only when none is. */
    setConversation(active: boolean): void;
    /** The user called the robot by name. */
    onWake(listener: () => void): Unsubscribe;
    /** The robot set off (how it walks) or arrived (`null`). */
    onWalk(listener: (walk: RobotWalk | null) => void): Unsubscribe;
    onMenuAction(listener: (action: MenuAction) => void): Unsubscribe;
  };
}

declare global {
  interface Window {
    readonly mindos: MindosBridge;
  }
}
