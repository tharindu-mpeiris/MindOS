/**
 * One live voice session over LiveKit: join the room, publish the microphone,
 * play the agent's voice, stream both sides' transcripts, and answer the
 * agent's commands with `runCommand`.
 *
 * `livekit-client` is imported only when a session starts, so a user who never
 * speaks to MindOS never downloads it.
 */
import type {
  Participant,
  RemoteTrack,
  Room,
  RpcInvocationData,
  TextStreamReader,
} from 'livekit-client';
import { runCommand, type CommandHost } from '@/features/voice/lib/commands';
import {
  parseVoiceCommand,
  VOICE_RPC_METHOD,
  type AgentState,
} from '@/features/voice/lib/protocol';

/** Topic LiveKit Agents publishes transcripts on. */
const TRANSCRIPTION_TOPIC = 'lk.transcription';

/** How long to wait for the agent to join before saying it is not running. */
const AGENT_JOIN_TIMEOUT_MS = 15_000;

/** Shown when no agent joins: the voice worker is not running or cannot reach LiveKit. */
export const AGENT_MISSING_MESSAGE =
  'The voice assistant did not join. Start the voice worker (MindOs.Voice) and try again.';

/** One line of the conversation. Interim lines are replaced as speech continues. */
export interface TranscriptLine {
  readonly id: string;
  readonly speaker: 'user' | 'agent';
  readonly text: string;
  readonly final: boolean;
}

/** What the session reports to the voice controller. */
export interface SessionHandlers extends CommandHost {
  onAgentState(state: AgentState): void;
  onTranscript(line: TranscriptLine): void;
  /** Whether the user's microphone currently hears speech — drives the orb. */
  onUserSpeaking(speaking: boolean): void;
  onReconnecting(reconnecting: boolean): void;
  /** The session closed: the user ended it, the agent left, or the connection dropped. */
  onClosed(reason: string): void;
}

/** A running session. */
export interface LiveSession {
  close(): Promise<void>;
  setMicrophone(enabled: boolean): Promise<void>;
}

/** What the browser needs to join. */
export interface JoinGrant {
  readonly url: string;
  readonly token: string;
}

/** Joins the room and starts talking. Rejects when the room, the microphone or the agent is unavailable. */
export async function openLiveSession(
  grant: JoinGrant,
  handlers: SessionHandlers,
): Promise<LiveSession> {
  const { Room, RoomEvent, Track, ParticipantEvent } = await import('livekit-client');

  const room: Room = new Room({ adaptiveStream: false, dynacast: false });
  const players = new Set<HTMLMediaElement>();
  let closed = false;

  const finish = (reason: string) => {
    if (closed) return;
    closed = true;
    players.forEach((player) => {
      player.remove();
    });
    players.clear();
    handlers.onClosed(reason);
  };

  room.registerRpcMethod(VOICE_RPC_METHOD, async (data: RpcInvocationData) => {
    let payload: unknown;

    try {
      payload = JSON.parse(data.payload);
    } catch {
      return JSON.stringify({ ok: false, message: 'The command was not readable.' });
    }

    const command = parseVoiceCommand(payload);

    return JSON.stringify(
      'error' in command
        ? { ok: false, message: command.error }
        : await runCommand(command, handlers),
    );
  });

  room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, (reader: TextStreamReader, from) => {
    const attributes = reader.info.attributes ?? {};
    const transcribedTrack = attributes['lk.transcribed_track_id'];
    const isMine =
      from.identity === room.localParticipant.identity ||
      (transcribedTrack !== undefined &&
        [...room.localParticipant.trackPublications.values()].some(
          (publication) => publication.trackSid === transcribedTrack,
        ));

    const id = attributes['lk.segment_id'] ?? reader.info.id;
    const speaker = isMine ? 'user' : 'agent';

    void (async () => {
      let text = '';

      for await (const chunk of reader) {
        text += chunk;
        handlers.onTranscript({ id, speaker, text, final: false });
      }

      handlers.onTranscript({ id, speaker, text, final: true });
    })();
  });

  room.on(
    RoomEvent.ParticipantAttributesChanged,
    (_changed: Record<string, string>, participant: Participant) => {
      const state = participant.attributes['lk.agent.state'];
      if (participant.isAgent && state !== undefined) handlers.onAgentState(state as AgentState);
    },
  );

  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
    if (track.kind !== Track.Kind.Audio) return;

    const player = track.attach();
    player.dataset.voiceUi = 'true';
    player.hidden = true;
    document.body.appendChild(player);
    players.add(player);
  });

  room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
    track.detach().forEach((player) => {
      player.remove();
      players.delete(player);
    });
  });

  room.localParticipant.on(ParticipantEvent.IsSpeakingChanged, (speaking: boolean) => {
    handlers.onUserSpeaking(speaking);
  });

  room.on(RoomEvent.Reconnecting, () => {
    handlers.onReconnecting(true);
  });
  room.on(RoomEvent.Reconnected, () => {
    handlers.onReconnecting(false);
  });

  // The agent leaving — a goodbye or its idle timeout — ends the session, so
  // the dock returns to standby instead of listening into an empty room.
  room.on(RoomEvent.ParticipantDisconnected, (participant: Participant) => {
    if (participant.isAgent) {
      void room.disconnect().then(() => {
        finish('agent-left');
      });
    }
  });
  room.on(RoomEvent.Disconnected, () => {
    finish('disconnected');
  });

  handlers.onAgentState('connecting');
  await room.connect(grant.url, grant.token, { autoSubscribe: true });

  try {
    await room.localParticipant.setMicrophoneEnabled(
      true,
      { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      // Records from the moment the mic opens and replays it to the agent once
      // it joins, so a user who starts talking straight away is not cut off —
      // the way you can start speaking as soon as someone picks up the phone.
      { preConnectBuffer: true },
    );
  } catch (error) {
    await room.disconnect();
    throw error;
  }

  if (!(await agentJoined(room, RoomEvent.ParticipantConnected))) {
    closed = true;
    await room.disconnect();
    throw new Error(AGENT_MISSING_MESSAGE);
  }

  return {
    async close() {
      await room.disconnect();
      finish('user');
    },
    async setMicrophone(enabled) {
      await room.localParticipant.setMicrophoneEnabled(enabled);
    },
  };
}

/**
 * Resolves true once an agent is in the room, or false after the timeout.
 *
 * The room exists as soon as the browser joins; the agent is a separate
 * process that may not be running. Without this check the user would talk
 * into an empty room and hear nothing back.
 */
function agentJoined(room: Room, connectedEvent: 'participantConnected'): Promise<boolean> {
  if ([...room.remoteParticipants.values()].some((participant) => participant.isAgent)) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    const onJoin = (participant: Participant) => {
      if (!participant.isAgent) return;
      window.clearTimeout(timer);
      room.off(connectedEvent, onJoin);
      resolve(true);
    };

    const timer = window.setTimeout(() => {
      room.off(connectedEvent, onJoin);
      resolve(false);
    }, AGENT_JOIN_TIMEOUT_MS);

    room.on(connectedEvent, onJoin);
  });
}
