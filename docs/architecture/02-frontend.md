# 02 — Frontend Architecture

## Current state

`apps/web` has an unusually clean component tree — atoms → molecules →
organisms → templates → pages, consistently applied. That stays.

What needs replacing is the **data layer**. Today every hook is hand-rolled
`useState` + `fetch` (`use-chats.ts`, `use-mcp-servers.ts`, `use-graph-store.ts`),
which means no request deduplication, no cache invalidation, no retry, no
optimistic updates, and no background refetch. That is the single largest source
of latent frontend bugs in the repo.

## Target structure

```
apps/web/src/
├── app/                          # App Router — routing + RSC data loading only
│   ├── layout.tsx                # root shell, providers, fonts
│   ├── page.tsx                  # workspace entry (RSC)
│   ├── api/
│   │   └── livekit/token/route.ts   # proxies token mint, keeps API URL private
│   └── (workspace)/
│       ├── layout.tsx
│       ├── chat/[chatId]/page.tsx
│       └── call/[sessionId]/page.tsx
│
├── components/                   # PRESENTATION ONLY — no data fetching
│   ├── atoms/                    # button, input, badge, spinner, status-dot …
│   ├── molecules/                # message-bubble, chat-composer, hud-panel …
│   ├── organisms/                # chat-panel, graph-canvas, mission/* …
│   ├── templates/                # workspace-shell, mission-control-shell
│   └── pages/                    # mission-control-page, workspace-page
│
├── features/                     # VERTICAL SLICES — the new layer
│   ├── chat/
│   │   ├── api/                  # query/mutation fns + queryKeys
│   │   ├── hooks/                # useChats, useSendMessage, useChatStream
│   │   ├── model/                # zod-derived view types, selectors
│   │   └── index.ts              # PUBLIC SURFACE — the only legal import path
│   ├── voice/
│   │   ├── api/                  # token mint, session lifecycle
│   │   ├── hooks/                # useVoiceRoom, useAgentState, useTranscript
│   │   ├── lib/                  # LiveKit room adapter, audio metering
│   │   └── index.ts
│   ├── agent/                    # tool timeline, step trace, handoff banner
│   ├── knowledge/                # notes, files, RAG search
│   ├── graph/                    # knowledge graph canvas + inspector
│   └── mcp/                      # MCP server management
│
├── hooks/                        # cross-feature only (useMediaQuery, useHotkey)
├── services/                     # transport clients
│   ├── http.ts                   # typed fetch wrapper, error normalization
│   ├── socket.ts                 # Socket.IO singleton + namespace factory
│   └── livekit.ts                # room connection lifecycle
├── stores/                       # Zustand — ephemeral client state ONLY
│   ├── voice-session.store.ts
│   ├── workspace-ui.store.ts
│   └── command-palette.store.ts
├── providers/                    # QueryProvider, SocketProvider, ThemeProvider
├── lib/                          # env, utils, formatters, graph-colors
└── types/                        # local view types; domain types from @mindos/shared
```

### Atomic Design — the rule that keeps it honest

The tree only stays clean if one rule is enforced:

> **`components/` may not fetch, subscribe, or mutate.** Everything under
> `components/` receives data via props and emits via callbacks.

All I/O lives in `features/*`. An organism like `chat-panel.tsx` takes
`messages`, `isStreaming`, and `onSend`; the feature hook `useChatStream()`
supplies them. This is what makes the organisms testable in isolation and
reusable across the chat dock and the call view.

Layer contract:

| Layer | May import | Must not |
|---|---|---|
| `atoms` | `lib/utils`, CVA | anything above it |
| `molecules` | atoms | organisms, features |
| `organisms` | atoms, molecules | features, stores, services |
| `templates` | organisms | features |
| `pages` | templates, organisms, **features** | services directly |
| `features/x` | services, stores, `@mindos/shared`, components | `features/y/internal` |

Cross-feature imports go through `features/y` (the barrel), never into its
internals. Enforced with an ESLint `no-restricted-imports` rule — see
[11-standards.md](11-standards.md).

## Server vs Client Components

Default to Server Components. Reach for `'use client'` only at the boundary
where interactivity actually begins.

| Concern | Type | Why |
|---|---|---|
| Workspace shell, nav, static panels | Server | No interactivity; ships zero JS |
| Chat history list (initial render) | Server | Streamed from DB, hydrated into the Query cache |
| Chat composer, message stream | Client | Socket subscription, controlled input |
| Voice orb, call controls | Client | WebRTC, AudioContext, RAF metering |
| Graph canvas | Client | Canvas + force simulation |
| MCP manager forms | Client | RHF + validation |
| Settings pages | Server shell + Client form | Data on the server, interaction on the client |

**Hydration pattern.** Server Components prefetch into a dehydrated Query cache
so the client mounts already-populated — no loading flash on first paint:

```tsx
// app/(workspace)/chat/[chatId]/page.tsx  — Server Component
export default async function ChatPage({ params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  const qc = new QueryClient();

  await qc.prefetchQuery({
    queryKey: chatKeys.messages(chatId),
    queryFn: () => fetchMessages(chatId),
  });

  return (
    <HydrationBoundary state={dehydrate(qc)}>
      <ChatPanelContainer chatId={chatId} />
    </HydrationBoundary>
  );
}
```

Note Next.js 15 makes `params` a Promise — existing pages must be audited for
this during the upgrade.

## State strategy

Four distinct kinds of state, four distinct tools. Conflating them is how
frontends rot.

| Kind | Tool | Examples |
|---|---|---|
| **Server state** | TanStack Query | chats, messages, notes, files, MCP servers, agents |
| **Realtime stream state** | Query cache, written by socket handlers | streaming tokens, agent state, tool progress |
| **Ephemeral client state** | Zustand | mic level, orb animation, panel open/closed, command palette |
| **Form state** | React Hook Form + zod | MCP server form, agent config, settings |

### Server state — TanStack Query

Centralized, hierarchical query keys so invalidation is precise:

```ts
// features/chat/api/keys.ts
export const chatKeys = {
  all:       ['chats'] as const,
  lists:     () => [...chatKeys.all, 'list'] as const,
  list:      (f: ChatFilters) => [...chatKeys.lists(), f] as const,
  details:   () => [...chatKeys.all, 'detail'] as const,
  detail:    (id: string) => [...chatKeys.details(), id] as const,
  messages:  (id: string) => [...chatKeys.detail(id), 'messages'] as const,
};
```

Defaults tuned for a realtime app — the socket is the invalidation signal, so
aggressive polling is wasteful:

```ts
new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,   // socket keeps us fresh
      retry: (count, err) =>
        err instanceof ApiError && err.status >= 400 && err.status < 500
          ? false                     // never retry client errors
          : count < 2,
    },
  },
});
```

### Realtime — socket writes into the Query cache

Streaming tokens do **not** live in component state. They are written into the
Query cache so any mounted consumer sees them and the data has one home:

```ts
// features/chat/hooks/use-chat-stream.ts
export function useChatStream(chatId: string) {
  const qc = useQueryClient();
  const socket = useSocket('/chat');

  useEffect(() => {
    const onDelta = ({ messageId, delta }: ResponseStreamEvent) => {
      qc.setQueryData<Message[]>(chatKeys.messages(chatId), (prev = []) =>
        prev.map((m) => (m.id === messageId ? { ...m, content: m.content + delta } : m)),
      );
    };
    const onDone = () => qc.invalidateQueries({ queryKey: chatKeys.messages(chatId) });

    socket.on(WS_EVENTS.RESPONSE_STREAM, onDelta);
    socket.on(WS_EVENTS.RESPONSE_COMPLETED, onDone);
    return () => {
      socket.off(WS_EVENTS.RESPONSE_STREAM, onDelta);
      socket.off(WS_EVENTS.RESPONSE_COMPLETED, onDone);
    };
  }, [chatId, qc, socket]);
}
```

`setQueryData` per token is cheap (it is a synchronous cache write plus a
render), but at high token rates it should be batched — accumulate deltas in a
ref and flush on `requestAnimationFrame`. Do this from the start; retrofitting it
after the UI stutters is harder.

### Ephemeral — Zustand

Only for state that is genuinely client-only and never persisted:

```ts
// stores/voice-session.store.ts
interface VoiceSessionState {
  micLevel: number;                    // 0..1, updated at 60fps — must not touch Query
  agentState: AgentState;
  isMuted: boolean;
  setMicLevel: (v: number) => void;
  setAgentState: (s: AgentState) => void;
  toggleMute: () => void;
}
```

`micLevel` updating 60 times a second is exactly why this is separate. Use
selector subscriptions (`useVoiceStore((s) => s.micLevel)`) so only the orb
re-renders.

## API communication

Typed wrapper with normalized errors. All request and response shapes come from
`@mindos/shared` zod contracts, so the client and server cannot drift:

```ts
// services/http.ts
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${env.apiUrl}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...init?.headers },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.code ?? 'UNKNOWN', body.message ?? res.statusText);
  }
  return schema.parse(await res.json());   // fail loudly on contract drift
}
```

Parsing responses against the zod schema in development catches backend contract
changes at the boundary instead of as a `undefined is not an object` three
components deep. In production, `schema.parse` can be swapped for a passthrough
if the cost matters — measure before doing so.

## Error handling

Three tiers, because they fail differently:

1. **Route errors** — `app/**/error.tsx` boundaries. Catch render/data failures,
   offer a reset.
2. **Feature errors** — an `ErrorBoundary` per organism so a broken graph canvas
   does not take down the chat dock.
3. **Mutation errors** — surfaced inline (form field) or as a `sonner` toast;
   never silent.

The realtime layer adds a fourth concern: **connection state is UI state**.
Socket disconnect, LiveKit reconnecting, and agent-error must all be visible.
A silent dead socket looks identical to an idle agent, which is the worst
possible failure mode in a voice product.

```tsx
// components/molecules/connection-banner.tsx
{status === 'reconnecting' && <Banner tone="warn">Reconnecting…</Banner>}
{status === 'failed'       && <Banner tone="error" action={retry}>Connection lost</Banner>}
```

## Loading states

| Situation | Treatment |
|---|---|
| Initial route load | RSC + `loading.tsx` with skeletons matching final layout |
| Cached-but-refetching | Show stale data, subtle indicator — never a spinner over content |
| Mutation in flight | Optimistic update + disabled control |
| Agent thinking | Determinate step trace, not a spinner |
| Tool executing | Named progress: "Searching your notes…" |

The agent case matters most. A spinner during a 4-second tool call reads as
"broken". The step trace (`agent.thinking` → `tool.started` → `tool.completed`)
already exists in the WS contract — surface it. Perceived latency drops sharply
when the user can see what the agent is doing.

## Streaming UI

Two independent streams during a voice turn, and they must be visually distinct:

- **User transcript** — interim STT results, low confidence, revised in place.
  Render at reduced opacity until finalized so corrections do not look like bugs.
- **Agent response** — token stream, append-only.

```tsx
<TranscriptLine
  text={transcript.text}
  variant={transcript.isFinal ? 'final' : 'interim'}   // opacity-60 + italic
/>
```

Barge-in makes this subtle: when the user interrupts, the agent's partial
response must stop *and remain visible*, truncated at the point audio actually
stopped. Deleting it loses conversational context the user heard. Mark it
visually as interrupted rather than removing it.

## Migration path

Incremental, no big-bang rewrite:

1. Add `@tanstack/react-query`, `zustand`, `react-hook-form`, `@hookform/resolvers`,
   `zod`, `@livekit/components-react`, `livekit-client`.
2. Add `QueryProvider` to `providers.tsx` alongside the existing providers.
3. Port one hook at a time, starting with `use-mcp-servers.ts` (simplest CRUD,
   lowest blast radius), then `use-chats.ts`.
4. Create `features/voice/` fresh; leave `use-voice-agent.ts` running until the
   LiveKit path reaches parity, then delete it.
5. Introduce `features/` boundaries as hooks move; add the ESLint import rule
   once the first two features are in place.

Steps 1–3 are independent of the voice work and can land immediately.
