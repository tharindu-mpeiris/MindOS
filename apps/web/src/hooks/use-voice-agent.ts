'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  WS_EVENTS,
  settingsPanelLabel,
  type AgentReplyEvent,
  type AgentState,
  type AgentStepEvent,
  type UiAction,
} from '@mindos/shared';
import { env } from '@/lib/env';
import { matchSettingsPanel } from '@/lib/panel-intent';
import { SpeechQueue, type SpeechSink } from '@/lib/speech-queue';
import { parseWakePhrase } from '@/lib/wake-phrase';

type SpeechRecognitionLike = any;

/**
 * How long a bare wake phrase keeps the agent armed for a follow-up.
 *
 * Bounded on purpose. An agent that stays armed indefinitely after hearing its
 * name will eventually capture an unrelated sentence and act on it.
 */
const ARMED_WINDOW_MS = 10_000;

/** Delay before restarting recognition, so a hard failure cannot hot-loop. */
const RESTART_DELAY_MS = 400;

export type MicPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

interface VoiceAgent {
  connected: boolean;
  supported: boolean;
  state: AgentState;
  /** Ambient recognition is running — the mic is open. */
  listening: boolean;
  /** Addressed by name and waiting for the command. */
  awake: boolean;
  micPermission: MicPermission;
  /** 0..1 mic amplitude, drives the voice trace. */
  level: number;
  transcript: string;
  reply: string;
  steps: AgentStepEvent[];
  error: string | null;
  /** Latest UI instruction, from a local match or the agent's tool call. */
  uiAction: UiAction | null;
  /** Clear after handling, so the same action can be issued twice. */
  consumeUiAction: () => void;
  /** One-time permission gesture. Only needed while `micPermission` is not granted. */
  enableVoice: () => Promise<void>;
  /** Send a command — typed or spoken. Local intent match first, model second. */
  ask: (text: string) => void;
}

/**
 * The MINDOS agent: ambient wake-word listening, and the bridge to the
 * conversation runtime.
 *
 * mic → Web Speech STT → wake phrase → (local intent | /agent WS → Gemini) →
 * streamed tokens → SpeechSynthesis TTS.
 *
 * Two properties are worth stating plainly because they are privacy-relevant:
 *
 *  - **Audio never leaves the browser.** Recognition is local; only the text
 *    following a matched wake phrase is sent to the server.
 *  - **Speech without a wake phrase is discarded** in `onresult` and is never
 *    put into state, rendered, or transmitted.
 *
 * Listening resumes automatically on later visits because the microphone
 * permission persists per origin. It cannot start on the very first visit
 * without a user gesture — that is a browser rule, and `enableVoice` is it.
 */
export function useVoiceAgent(): VoiceAgent {
  const socketRef = useRef<Socket | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const speechRef = useRef<SpeechQueue | null>(null);
  /** Set while ambient mode should be running; gates the `onend` restart. */
  const ambientRef = useRef(false);
  const armedUntilRef = useRef(0);

  const [connected, setConnected] = useState(false);
  const [supported, setSupported] = useState(true);
  const [micPermission, setMicPermission] = useState<MicPermission>('prompt');
  const [state, setState] = useState<AgentState>('idle');
  const [listening, setListening] = useState(false);
  const [awake, setAwake] = useState(false);
  const [level, setLevel] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [reply, setReply] = useState('');
  const [steps, setSteps] = useState<AgentStepEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uiAction, setUiAction] = useState<UiAction | null>(null);

  // ── WebSocket to the agent ────────────────────────────────────────────────
  useEffect(() => {
    const socket = io(`${env.apiUrl}/agent`, {
      withCredentials: true,
      transports: ['websocket'],
    });
    socketRef.current = socket;
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    const speech = new SpeechQueue(browserSpeechSink(() => setState('idle')));
    speechRef.current = speech;

    socket.on(WS_EVENTS.AGENT_STATE, ({ state }: { state: AgentState }) =>
      setState(state),
    );
    socket.on(WS_EVENTS.AGENT_STEP, (step: AgentStepEvent) =>
      setSteps((prev) => [...prev.slice(-6), step]),
    );

    // Streamed text. Speaking here rather than on AGENT_REPLY is what makes
    // the reply start while Gemini is still generating it.
    socket.on(WS_EVENTS.AGENT_TOKEN, ({ token }: { token: string }) => {
      setReply((prev) => prev + token);
      speech.push(token);
    });

    socket.on(WS_EVENTS.AGENT_REPLY, (r: AgentReplyEvent) => {
      // The final payload is authoritative for display: streamed tokens can be
      // truncated by barge-in, and the server sends what was actually spoken.
      setReply(r.text);
      speech.flush();
      // A no-op when streaming already spoke. Covers the greeting and any
      // non-streamed path, without ever saying a reply twice.
      speech.speakWhole(r.text);
    });

    // The agent resolved a settings request the local matcher could not.
    socket.on(WS_EVENTS.AGENT_UI_ACTION, (action: UiAction) =>
      setUiAction(action),
    );

    socket.on(WS_EVENTS.AGENT_ERROR, ({ message }: { message: string }) => {
      setError(message);
      speech.cancel();
      setState('idle');
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  const sendToModel = useCallback((text: string) => {
    setError(null);
    setSteps([]);
    setReply('');
    setState('thinking');
    // Barge-in: stop the previous reply mid-sentence rather than letting it
    // finish over the top of the new turn.
    speechRef.current?.cancel();
    speechRef.current?.reset();
    socketRef.current?.emit(WS_EVENTS.AGENT_ASK, {
      transcript: text,
      useRag: true,
    });
  }, []);

  /**
   * Route a command. Local intent match first; the model only sees what the
   * matcher could not resolve, which is what keeps "open MCP configuration"
   * off a free-tier request budget.
   */
  const ask = useCallback(
    (text: string) => {
      const command = text.trim();
      if (!command) return;

      setAwake(false);
      armedUntilRef.current = 0;
      setTranscript(command);

      const panel = matchSettingsPanel(command);
      if (panel) {
        const label = settingsPanelLabel(panel);
        setError(null);
        setSteps([]);
        setReply(`Opening ${label}.`);
        setUiAction({ type: 'open_panel', panel });
        // Spoken locally: the confirmation is worth hearing, and synthesising
        // it here costs nothing where a model round trip would.
        speechRef.current?.cancel();
        speechRef.current?.reset();
        speechRef.current?.speakWhole(`Opening ${label}.`);
        return;
      }

      sendToModel(command);
    },
    [sendToModel],
  );

  const consumeUiAction = useCallback(() => setUiAction(null), []);

  // ── Mic level metering ────────────────────────────────────────────────────
  const stopMetering = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setLevel(0);
  }, []);

  const startMetering = useCallback(async () => {
    if (streamRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) {
          const x = (v - 128) / 128;
          sum += x * x;
        }
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 3));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      /* mic denied — the agent still works by keyboard, just without a trace */
    }
  }, []);

  // ── Ambient speech recognition ────────────────────────────────────────────
  /**
   * Handle one finalised utterance.
   *
   * Held in a ref so the recognition instance never has to be torn down and
   * rebuilt when a dependency changes — restarting recognition mid-sentence
   * loses the sentence.
   */
  const onUtteranceRef = useRef<(text: string) => void>(() => undefined);
  onUtteranceRef.current = (text: string) => {
    const armed = Date.now() < armedUntilRef.current;

    if (armed) {
      // Already addressed; this utterance is the command itself.
      armedUntilRef.current = 0;
      setAwake(false);
      ask(text);
      return;
    }

    const { awake: addressed, command } = parseWakePhrase(text);
    if (!addressed) {
      // Not for us. Discarded here — never stored, shown, or transmitted.
      return;
    }

    if (command) {
      ask(command);
      return;
    }

    // Bare wake phrase: arm and wait for the next utterance.
    armedUntilRef.current = Date.now() + ARMED_WINDOW_MS;
    setAwake(true);
    setError(null);
    setTranscript('');
    setState('listening');
  };

  const startAmbient = useCallback(() => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) {
      setSupported(false);
      return;
    }
    if (recognitionRef.current) return;

    const rec: SpeechRecognitionLike = new SR();
    rec.lang = 'en-US';
    rec.interimResults = true;
    // Ambient listening: the browser still stops on long silences, which is
    // what the onend restart below exists to paper over.
    rec.continuous = true;

    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const result = e.results[i];
        const text: string = result[0]?.transcript ?? '';
        if (result.isFinal) onUtteranceRef.current(text);
      }
    };

    rec.onerror = (e: any) => {
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        // Permission revoked mid-session. Stop rather than restart-looping
        // against a decision the user already made.
        ambientRef.current = false;
        setMicPermission('denied');
        setListening(false);
        setError('Microphone access was denied.');
      }
      // 'no-speech' and 'aborted' are routine in ambient mode; onend restarts.
    };

    rec.onend = () => {
      recognitionRef.current = null;
      if (!ambientRef.current) {
        setListening(false);
        return;
      }
      window.setTimeout(() => {
        if (ambientRef.current) startAmbientRef.current();
      }, RESTART_DELAY_MS);
    };

    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      // start() throws if it is already running; the instance is still valid.
    }
  }, []);

  // Stable handle for the onend restart, which is created before startAmbient
  // is in scope for itself.
  const startAmbientRef = useRef(startAmbient);
  startAmbientRef.current = startAmbient;

  const beginAmbient = useCallback(() => {
    if (ambientRef.current) return;
    ambientRef.current = true;
    void startMetering();
    startAmbientRef.current();
  }, [startMetering]);

  /**
   * The one-time permission gesture.
   *
   * Browsers will not open a microphone without one, so this is the single
   * click the "no click to activate" requirement cannot avoid. Once granted,
   * the permission persists for the origin and the effect below starts ambient
   * listening on every subsequent load with no interaction at all.
   */
  const enableVoice = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Metering re-acquires its own stream; release this probe immediately so
      // two live captures do not sit open.
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      setError(null);
      beginAmbient();
    } catch {
      setMicPermission('denied');
      setError('Microphone access was denied.');
    }
  }, [beginAmbient]);

  // Detect an already-granted permission and resume listening unprompted.
  useEffect(() => {
    let cancelled = false;

    const detect = async () => {
      const SR =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition;
      if (!SR) {
        setSupported(false);
        setMicPermission('unsupported');
        return;
      }
      if (!navigator.permissions?.query) {
        // Safari and older browsers: no way to ask without prompting, so leave
        // it to the user rather than triggering a permission dialog on load.
        setMicPermission('prompt');
        return;
      }
      try {
        const status = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (cancelled) return;
        const apply = (s: string) => {
          setMicPermission(s as MicPermission);
          if (s === 'granted') beginAmbient();
        };
        apply(status.state);
        status.onchange = () => apply(status.state);
      } catch {
        setMicPermission('prompt');
      }
    };

    void detect();
    return () => {
      cancelled = true;
    };
  }, [beginAmbient]);

  // Drop the armed flag when its window lapses, so the indicator does not sit
  // lit while the agent has actually gone back to ignoring the room.
  useEffect(() => {
    if (!awake) return;
    const timer = window.setTimeout(() => {
      if (Date.now() >= armedUntilRef.current) {
        setAwake(false);
        setState((s) => (s === 'listening' ? 'idle' : s));
      }
    }, ARMED_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [awake]);

  useEffect(
    () => () => {
      ambientRef.current = false;
      recognitionRef.current?.stop?.();
      recognitionRef.current = null;
      stopMetering();
    },
    [stopMetering],
  );

  return {
    connected,
    supported,
    state,
    listening,
    awake,
    micPermission,
    level,
    transcript,
    reply,
    steps,
    error,
    uiAction,
    consumeUiAction,
    enableVoice,
    ask,
  };
}

/**
 * SpeechQueue backed by the browser's speech synthesiser.
 *
 * `speechSynthesis` maintains its own utterance queue, so consecutive
 * sentences play back-to-back without a seam — the queue here only decides
 * *when* a fragment is ready, never how it is scheduled.
 *
 * `onIdle` fires when the queue drains rather than per utterance, so the state
 * does not flicker back to idle between sentences of one reply.
 */
function browserSpeechSink(onIdle: () => void): SpeechSink {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

  return {
    speak(text: string) {
      if (!synth) {
        onIdle();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.03;
      utterance.pitch = 0.9;
      const settle = () => {
        // Only idle once nothing further is queued or mid-flight.
        if (!synth.pending && !synth.speaking) onIdle();
      };
      utterance.onend = settle;
      utterance.onerror = settle;
      synth.speak(utterance);
    },
    cancel() {
      synth?.cancel();
    },
  };
}
