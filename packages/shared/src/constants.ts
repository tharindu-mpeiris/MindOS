/** Shared, environment-independent constants. */

export const APP_NAME = 'MindOS';

export const WS_EVENTS = {
  // Chat streaming
  CHAT_TOKEN: 'chat:token',
  CHAT_DONE: 'chat:done',
  CHAT_ERROR: 'chat:error',
  // Ingestion / async jobs
  FILE_STATUS: 'file:status',
  // Knowledge graph (real-time)
  GRAPH_SNAPSHOT: 'graph:snapshot',
  GRAPH_NODE_ADDED: 'graph:node_added',
  GRAPH_EDGE_ADDED: 'graph:edge_added',
  // Voice agent (JARVIS)
  AGENT_ASK: 'agent:ask',
  AGENT_STATE: 'agent:state', // thinking | speaking | idle
  AGENT_STEP: 'agent:step', // tool call / result trace
  AGENT_TOKEN: 'agent:token', // streamed reply text
  AGENT_REPLY: 'agent:reply', // final reply (spoken by client)
  AGENT_ERROR: 'agent:error',
  // An instruction to change what is on screen — opening a settings panel.
  // Its own event because it is the one tool outcome the client must *act* on
  // rather than read out.
  AGENT_UI_ACTION: 'agent:ui_action',

  // ── Connection ────────────────────────────────────────────────────────────
  CONNECTION_READY: 'connection.ready',

  // ── Voice lifecycle (LiveKit transport) ───────────────────────────────────
  VOICE_START: 'voice.start',
  VOICE_CONNECTED: 'voice.connected',
  VOICE_END: 'voice.end',
  VOICE_ENDED: 'voice.ended',

  // ── Transcription ─────────────────────────────────────────────────────────
  // `partial` is high-frequency and low-confidence: render it at reduced
  // opacity so in-place corrections do not look like bugs.
  TRANSCRIPT_PARTIAL: 'transcript.partial',
  TRANSCRIPT_FINAL: 'transcript.final',

  // ── Turn lifecycle ────────────────────────────────────────────────────────
  MESSAGE_CREATED: 'message.created',
  AGENT_THINKING: 'agent.thinking',
  TOOL_STARTED: 'tool.started',
  TOOL_COMPLETED: 'tool.completed',
  // Confirmation gate for WRITE/EXTERNAL tools. The reply carries the
  // execution id — approval is never inferred from the transcript.
  TOOL_CONFIRM: 'tool.confirm',
  TOOL_CONFIRM_REPLY: 'tool.confirm_reply',
  RESPONSE_STREAM: 'response.stream',
  RESPONSE_COMPLETED: 'response.completed',
  RESPONSE_INTERRUPTED: 'response.interrupted',

  // ── Session ───────────────────────────────────────────────────────────────
  SESSION_HANDOFF: 'session.handoff',
  SESSION_END: 'session.end',

  // ── Mission Control (HUD) ─────────────────────────────────────────────────
  // The snapshot is pushed once on connect; everything after it is a delta, so
  // the HUD never refetches a whole mission to move one gauge.
  MISSION_SNAPSHOT: 'mission:snapshot',
  MISSION_PATCH: 'mission:patch', // mission header fields changed
  MISSION_EVENT: 'mission:event', // one terminal log line
  MISSION_METRIC: 'mission:metric', // one gauge sample
  MISSION_PHASE: 'mission:phase', // pipeline advanced
  MISSION_OBJECTIVE: 'mission:objective', // one objective changed status
} as const;

export const API_ROUTES = {
  chats: '/api/chats',
  notes: '/api/notes',
  files: '/api/files',
  memories: '/api/memories',
  tasks: '/api/tasks',
  events: '/api/calendar/events',
  graph: '/api/graph',
  agents: '/api/agents',
  missions: '/api/missions',
  search: '/api/search',
} as const;

export const PAGINATION_DEFAULT_LIMIT = 20;
export const PAGINATION_MAX_LIMIT = 100;

// EMBEDDING_DIMENSIONS moved to ./models — it lived here as 1536, a leftover
// from the OpenAI era, while the pgvector column and the Gemini client had
// both been on 768 for some time. Nothing read the stale copy, but the next
// thing to import it would have silently written vectors of the wrong width.
export const RAG_CHUNK_SIZE = 1000;
export const RAG_CHUNK_OVERLAP = 200;
export const RAG_TOP_K = 8;
