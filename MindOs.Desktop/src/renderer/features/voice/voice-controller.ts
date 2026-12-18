/**
 * Starts and ends conversations, and hands a guest conversation to the user when they sign in.
 *
 * Signed in → a signed-in session. Not signed in → a guest session: talking never needs an
 * account (ADR-D6). After a mid-conversation sign-in the session is claimed, not restarted, so
 * nothing the user said is lost (ADR-D12).
 */
import type { AuthChangedEvent } from '../../../shared/desktop-protocol';
import { api } from '../../core/api-client';
import { AgentMissingError, type LiveSession, openLiveSession, type SessionHandlers } from './live-session';
import { MOUTH_CLOSED, type MouthShape } from './mouth-shape';

interface Grant {
  readonly sessionId: string;
  readonly roomUrl: string;
  readonly token: string;
}

/** Why a conversation couldn't start. */
export type StartFailure = 'unavailable' | 'agent-missing' | 'microphone' | 'offline';

/** One conversation at a time. */
export class VoiceController {
  private session: LiveSession | undefined;
  private sessionId: string | undefined;

  constructor(private readonly handlers: SessionHandlers) {}

  /** Whether a conversation is running. */
  get active(): boolean {
    return this.session !== undefined;
  }

  /** The shape of the agent's mouth right now; closed outside a conversation. */
  mouth(): MouthShape {
    return this.session?.mouth() ?? MOUTH_CLOSED;
  }

  /**
   * Start a conversation.
   *
   * @param signedIn - Whether to start a signed-in or a guest session.
   * @returns `undefined` on success, or why it failed.
   */
  async start(signedIn: boolean): Promise<StartFailure | undefined> {
    const body = {
      locale: navigator.language || 'en-US',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const granted = await api<Grant>('POST', signedIn ? '/api/voice/sessions' : '/api/voice/guest-sessions', body);
    if (!granted.ok) return granted.error.status === 0 ? 'offline' : 'unavailable';

    this.sessionId = granted.data.sessionId;
    try {
      this.session = await openLiveSession(
        { url: granted.data.roomUrl, token: granted.data.token },
        {
          ...this.handlers,
          onClosed: (reason) => {
            this.session = undefined;
            void this.reportEnd(reason === 'agent-left' ? 'agent_left' : 'disconnected');
            this.handlers.onClosed(reason);
          },
        },
      );
    } catch (error) {
      await this.reportEnd('failed');
      if (error instanceof AgentMissingError) return 'agent-missing';
      return error instanceof DOMException ? 'microphone' : 'unavailable';
    }
    await api('POST', `/api/voice/sessions/${granted.data.sessionId}/active`);
    return undefined;
  }

  /** End the conversation (the user clicked the robot, or the agent said goodbye). */
  async stop(): Promise<void> {
    const session = this.session;
    this.session = undefined;
    await this.reportEnd('user_left');
    await session?.close();
  }

  /**
   * The user just signed in: hand this conversation to them and tell the agent.
   *
   * @param event - The new auth state, as the agent will see it.
   */
  async signedIn(event: AuthChangedEvent): Promise<void> {
    if (!this.session || !this.sessionId) return;
    await api('POST', `/api/voice/sessions/${this.sessionId}/claim`);
    await this.session.notify(event);
  }

  private async reportEnd(reason: string): Promise<void> {
    const id = this.sessionId;
    if (!id) return;
    this.sessionId = undefined;
    await api('POST', `/api/voice/sessions/${id}/end`, { reason });
  }
}
