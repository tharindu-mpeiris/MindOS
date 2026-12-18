/**
 * One live conversation over LiveKit: join the room, publish the microphone, play the agent's
 * voice, stream its transcript, answer its commands, and tell it when the user signs in.
 *
 * Carried over from the former web client. `livekit-client` is imported only when a conversation
 * starts, so it never loads for a user who doesn't talk.
 */
import type {
  Participant,
  RemoteAudioTrack,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RpcInvocationData,
  TextStreamReader,
} from 'livekit-client';
import {
  type AuthChangedEvent,
  type CommandResult,
  type DesktopCommand,
  parseCommand,
  RPC,
} from '../../../shared/desktop-protocol';
import { MOUTH_CLOSED, mouthShape, type MouthShape } from './mouth-shape';

/** Topic LiveKit Agents publishes transcripts on. */
const TRANSCRIPTION_TOPIC = 'lk.transcription';

/** LiveKit Agents' track for the thinking sound: heard, but not spoken, so the lips ignore it. */
const BACKGROUND_TRACK = 'background_audio';

/** How long to wait for the agent to join before giving up. */
const AGENT_JOIN_TIMEOUT_MS = 15_000;

/** Thrown when no agent joins (the voice worker isn't running or can't reach LiveKit). */
export class AgentMissingError extends Error {}

/** What the session reports. */
export interface SessionHandlers {
  /** The agent's state attribute: `initializing`, `listening`, `thinking`, `speaking`. */
  onAgentState(state: string): void;
  /** A line of what the agent said; called repeatedly as it streams, then once with `final`. */
  onAgentLine(id: string, text: string, final: boolean): void;
  /** Whether the user's microphone hears speech. */
  onUserSpeaking(speaking: boolean): void;
  /** Run a command from the agent (through the access gate). */
  onCommand(command: DesktopCommand): Promise<CommandResult>;
  /** The conversation closed: the user ended it, the agent left, or the connection dropped. */
  onClosed(reason: string): void;
}

/** A running conversation. */
export interface LiveSession {
  close(): Promise<void>;
  /** Tell the agent something changed (the user signed in or out). */
  notify(event: AuthChangedEvent): Promise<void>;
  /** The shape of the agent's mouth for the sound playing right now. */
  mouth(): MouthShape;
}

/** Listens in on the agent's voice, for the lips. */
interface VoiceAnalyser {
  readonly track: RemoteTrack;
  readonly analyser: AnalyserNode;
  readonly spectrum: Uint8Array<ArrayBuffer>;
  cleanup(): Promise<void>;
}

/** What the desktop needs to join. */
export interface JoinGrant {
  readonly url: string;
  readonly token: string;
}

/**
 * Join the room and start talking.
 *
 * @throws When the room or the microphone is unavailable, or {@link AgentMissingError}.
 */
export async function openLiveSession(grant: JoinGrant, handlers: SessionHandlers): Promise<LiveSession> {
  const { Room, RoomEvent, Track, ParticipantEvent, createAudioAnalyser } = await import('livekit-client');

  const room: Room = new Room({ adaptiveStream: false, dynacast: false });
  const players = new Set<HTMLMediaElement>();
  let closed = false;
  let voice: VoiceAnalyser | undefined;

  const stopListeningTo = (track?: RemoteTrack): void => {
    if (!voice || (track && voice.track !== track)) return;
    void voice.cleanup();
    voice = undefined;
  };

  const finish = (reason: string): void => {
    if (closed) return;
    closed = true;
    stopListeningTo();
    for (const player of players) player.remove();
    players.clear();
    handlers.onClosed(reason);
  };

  room.registerRpcMethod(RPC.command, async (data: RpcInvocationData) => {
    let payload: unknown;
    try {
      payload = JSON.parse(data.payload);
    } catch {
      return JSON.stringify({ ok: false, message: 'The command was not readable.' });
    }
    const command = parseCommand(payload);
    const result: CommandResult =
      'error' in command ? { ok: false, message: command.error } : await handlers.onCommand(command);
    return JSON.stringify(result);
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
    if (isMine) return;
    const id = attributes['lk.segment_id'] ?? reader.info.id;
    void (async () => {
      let text = '';
      for await (const chunk of reader) {
        text += chunk;
        handlers.onAgentLine(id, text, false);
      }
      handlers.onAgentLine(id, text, true);
    })();
  });

  room.on(RoomEvent.ParticipantAttributesChanged, (_changed: Record<string, string>, participant: Participant) => {
    const state = participant.attributes['lk.agent.state'];
    if (participant.isAgent && state !== undefined) handlers.onAgentState(state);
  });

  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, publication: RemoteTrackPublication) => {
    if (track.kind !== Track.Kind.Audio) return;
    const player = track.attach();
    player.hidden = true;
    document.body.append(player);
    players.add(player);
    if (publication.trackName === BACKGROUND_TRACK) return;
    stopListeningTo();
    const { analyser, cleanup } = createAudioAnalyser(track as RemoteAudioTrack, {
      fftSize: 512,
      smoothingTimeConstant: 0.5,
      // Speech sits in this range; LiveKit's own defaults read nearly any sound as full volume.
      minDecibels: -90,
      maxDecibels: -20,
    });
    voice = { track, analyser, cleanup, spectrum: new Uint8Array(analyser.frequencyBinCount) };
  });
  room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
    stopListeningTo(track);
    for (const player of track.detach()) {
      player.remove();
      players.delete(player);
    }
  });

  room.localParticipant.on(ParticipantEvent.IsSpeakingChanged, (speaking: boolean) => {
    handlers.onUserSpeaking(speaking);
  });

  // The agent leaving (a goodbye, or its idle timeout) ends the conversation.
  room.on(RoomEvent.ParticipantDisconnected, (participant: Participant) => {
    if (participant.isAgent) void room.disconnect().then(() => { finish('agent-left'); });
  });
  room.on(RoomEvent.Disconnected, () => {
    finish('disconnected');
  });

  await room.connect(grant.url, grant.token, { autoSubscribe: true });
  try {
    await room.localParticipant.setMicrophoneEnabled(
      true,
      { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      // Records from the moment the mic opens and replays it to the agent once it joins, so
      // the user's first words aren't lost.
      { preConnectBuffer: true },
    );
  } catch (error) {
    await room.disconnect();
    throw error;
  }

  if (!(await agentJoined(room))) {
    closed = true;
    await room.disconnect();
    throw new AgentMissingError('The voice assistant did not join.');
  }

  return {
    async close() {
      await room.disconnect();
      finish('user');
    },
    mouth() {
      if (!voice) return MOUTH_CLOSED;
      voice.analyser.getByteFrequencyData(voice.spectrum);
      return mouthShape(voice.spectrum, voice.analyser.context.sampleRate);
    },
    async notify(event) {
      const agent = [...room.remoteParticipants.values()].find((p) => p.isAgent);
      if (!agent) return;
      await room.localParticipant
        .performRpc({ destinationIdentity: agent.identity, method: RPC.event, payload: JSON.stringify(event) })
        .catch(() => undefined);
    },
  };
}

/**
 * Resolve true once an agent is in the room, or false after the timeout. Without this the user
 * would talk into an empty room and hear nothing back.
 */
function agentJoined(room: Room): Promise<boolean> {
  if ([...room.remoteParticipants.values()].some((participant) => participant.isAgent)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const onJoin = (participant: Participant): void => {
      if (!participant.isAgent) return;
      window.clearTimeout(timer);
      room.off('participantConnected', onJoin);
      resolve(true);
    };
    const timer = window.setTimeout(() => {
      room.off('participantConnected', onJoin);
      resolve(false);
    }, AGENT_JOIN_TIMEOUT_MS);
    room.on('participantConnected', onJoin);
  });
}
