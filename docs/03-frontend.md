# 03 — Frontend architecture

`MindOs.UI` is a Vite single-page app: React 19, TypeScript 6, Tailwind CSS 4,
TanStack Query 5, React Router 7.

---

## Folder structure

```
MindOs.UI/
├── vite.config.ts          plugins, the @ alias, the dev proxy
├── tsconfig.app.json       strict, including exactOptionalPropertyTypes
├── eslint.config.js        type-aware linting
│
└── src/
    ├── styles/globals.css  the whole design-token system
    │
    ├── components/         atomic design — presentational only
    │   ├── atoms/          button, spinner, status-dot, micro-label, corner-frame,
    │   │                   grid-overlay, scan-overlay, wordmark, provider-mark,
    │   │                   progress-track, radial-gauge, sparkline, kbd, voice-orb
    │   ├── molecules/      hud-panel, notice, provider-button, gauge-card,
    │   │                   pipeline-step, objective-row, log-line, signal-row,
    │   │                   connection-banner
    │   ├── organisms/      sign-in-card, idle-warning-dialog, voice-dock
    │   │   └── mission/    mission-header, pipeline-footer, objective-tracker,
    │   │                   gauge-grid, signals-panel, terminal-log,
    │   │                   solution-path, agent-id-panel
    │   ├── templates/      auth-shell, mission-control-shell
    │   └── pages/          sign-in-page, mission-control-page, no-mission-page
    │
    ├── features/           everything that talks to the server
    │   ├── auth/
    │   │   ├── api/        auth.api.ts, keys.ts
    │   │   ├── components/ sign-in-container, require-auth
    │   │   ├── hooks/      use-sign-in-options, use-idle-timeout
    │   │   ├── auth-context.ts, auth-provider.tsx
    │   │   ├── sign-in-messages.ts, types.ts
    │   │   └── index.ts    the feature's public surface
    │   ├── mission/
    │   │   ├── api/        mission.api.ts, keys.ts
    │   │   ├── components/ mission-control-container
    │   │   ├── hooks/      use-mission, use-mission-stream, use-mission-voice
    │   │   ├── lib/        apply-delta.ts
    │   │   ├── mission-tone.ts, types.ts
    │   │   └── index.ts
    │   └── voice/
    │       ├── api/        voice.api.ts, keys.ts
    │       ├── components/ voice-dock-container
    │       ├── hooks/      use-voice-session, use-voice-action
    │       ├── lib/        protocol, live-session, commands, screen,
    │       │               action-registry, tones
    │       ├── types.ts
    │       └── index.ts
    │
    ├── lib/                api-client, api-error, env, hud-tone, utils
    └── providers/          query-provider
```

Two organising ideas, each doing a different job.

**Atomic design organises the visual vocabulary.** An atom is a thing with no
knowledge of the domain; an organism composes them into something recognisable; a
page lays organisms out. Nothing in `components/` fetches, mutates, or knows a route
exists.

**Feature folders organise the behaviour.** A feature owns its API calls, its query
keys, its hooks, its contracts, and the container that joins them to a page.
Everything outside imports from the feature's `index.ts`, so its internal layout can
change without a search-and-replace.

The split means a page can be rendered against a fixture with no server, and a
feature can be reasoned about without reading any JSX.

---

## Container and page

Every screen is a pair:

```
features/mission/components/mission-control-container.tsx   decides
components/pages/mission-control-page.tsx                   renders
```

The container runs the queries, subscribes to the hub, and resolves the four states
a mission screen can be in — loading, no mission, transport failure, the HUD. The
page is a pure function of a snapshot.

This is why `MissionControlPage` takes `snapshot`, `streamStatus` and three
callbacks rather than calling `useActiveMission()` itself.

---

## The design-token system

The palette is carried over from the previous client unchanged, including the one
idea that makes it work: **the accent is stored as raw HSL channels, not a finished
colour.**

```css
:root {
  --accent-hsl: 187 85% 53%;   /* channels, not hsl(...) */
  --hud-void:   213 68% 4%;
}
```

Every tinted surface composes those channels with its own alpha, so re-tinting the
entire HUD is a single variable write. `MissionControlShell` does exactly that: it
converts the mission's hex accent to channels and sets `--accent-hsl` on itself, and
every accented surface beneath follows.

### Why `@theme inline` matters

Tailwind v4 declares the theme in CSS. The distinction between `@theme` and
`@theme inline` is load-bearing here:

```css
@theme inline {
  --color-accent2: hsl(var(--accent-hsl));
}
```

Plain `@theme` would emit `--color-accent2` and make `bg-accent2` resolve to
`var(--color-accent2)` — whose value was already substituted at `:root`. Overriding
`--accent-hsl` further down the tree would then change nothing, because a custom
property's value is substituted in the scope where it is *declared*.

`inline` substitutes the declaration into the utility itself, so `bg-accent2`
compiles to `hsl(var(--accent-hsl))` and resolves at the element using it. That is
what keeps a per-mission re-tint working.

Opacity modifiers need no special handling in v4 — `border-hud-line/20` compiles to
`color-mix()`, which composes any CSS colour. The v3 `<alpha-value>` placeholder is
gone.

### A state never carries a colour

The rule runs from the database to the pixel:

```
server          status enum        MissionPhaseStatus.Active
client          mission-tone.ts    PHASE_STATUS_TONE → 'accent'
client          lib/hud-tone.ts    tone('accent') → classes
css             globals.css        --accent-hsl → a colour
```

Three steps, each with one job. A component takes a `Tone` and never a hex. The
design this HUD came from wrote colours inline at every call site — the same
`#4ade80` appeared in the objective row, the signal chip, the pipeline step and the
legend with no way to know they meant the same thing.

---

## Server state

TanStack Query owns everything that comes from the server. There is no Redux, no
Zustand, and no mission state in component state.

**The cache is the only store.** `useMissionStream` folds SignalR deltas into it with
pure reducers from `lib/apply-delta.ts`. Keeping a second copy in a component is how
a HUD shows one value in the gauge and another in the header.

**The snapshot query never refetches on a timer** (`staleTime: Infinity`). The hub
keeps it current. Polling would pull a whole mission to learn what a delta said.

**Mutations do not write to the cache** where the hub will report the same change.
`useAdvanceMission` discards its response, because `mission:phase` arrives moments
later and applying both is the one way the HUD could disagree with itself.

The reducers live apart from the socket that delivers the deltas, so the interesting
cases — an objective for a phase this snapshot does not hold, a re-delivered frame —
are testable without a server.

---

## The API client

A thin `fetch` wrapper in `lib/api-client.ts`, with three decisions in it.

**The access token lives in a module variable.** Not `localStorage`, not a readable
cookie. Script-reachable storage is what an injected script reads, and the refresh
token is already safe in an http-only cookie — persisting the access token would
give away the shorter-lived half for nothing. The cost is that a reload starts
tokenless until the first refresh.

**Refresh is single-flight.** Several queries can 401 in the same tick; the HUD
issues a handful on mount. Without this each would start its own refresh, and since
every refresh rotates the token, all but one would present an already-rotated token
and trip the server's replay detection — revoking the session the user was using.

**Retry-after-refresh is invisible to callers.** A component never sees the 401 that
was recovered from, and a genuinely ended session surfaces as one error rather than
a retry storm.

---

## Accessibility

Not an afterthought, and a few places where it changed the design:

- Decorative layers — grid, scanline, corner brackets, status dots, gauges — are
  `aria-hidden` and `pointer-events-none`. A dot that conveyed meaning only by hue
  would be unreadable to a third of users, so every state is also written out.
- The idle warning is a native `<dialog>` with `showModal()`, which gives focus
  trapping, the top-layer backdrop and Escape handling without a focus library.
  Escape extends the session rather than dismissing the warning — quietly closing it
  would hide an imminent sign-out.
- The terminal is a polite live region. Assertive would talk over everything else
  several times a second.
- Provider sign-in is a real anchor, because starting OAuth is a full-page
  navigation; `fetch` would follow the redirect in the background and never show the
  consent screen.
- All motion is opacity and transform only, and the global
  `prefers-reduced-motion` rule stops it.

---

## Voice

The voice dock is mounted once beside the page, inside the auth guard. A
conversation therefore survives the page switching between its states.

**How the agent acts.** Each agent decision arrives as one LiveKit RPC
(`mindos.command`) and is carried out in `lib/commands.ts`, with the same DOM
events a mouse or keyboard produces. `lib/screen.ts` reads the page the way a
screen reader does and enforces safety on the browser side, whatever the
model does:

- Controls that delete, discard, abort or sign out need `confirmed`.
- Secret fields refuse typing.
- The dock itself is marked `data-voice-ui`, so the agent never lists it.

**Teaching voice about a feature.** A feature calls two hooks from its
container:

- `useVoiceContext(key, text)` publishes a sentence describing what the page
  shows, which the agent reads at the start of every turn.
- `useVoiceAction({...}, enabled)` offers a typed operation backed by the
  feature's own mutations. `confirm` marks it as needing a spoken yes.

`use-mission-voice.ts` is the reference: it resolves "the second one" or
"next" against live data instead of asking the model to find a checkbox.

**Contract.** Every RPC payload is checked by `parseVoiceCommand` before
anything touches the DOM. An unknown kind, a wrong type or an unexpected field
is refused, never cast. `npm run test:contract` runs that validator against
`contracts/voice-protocol.examples.json` under Node's type stripping, which is
why `protocol.ts` has no imports. It needs Node 22.18 or newer.

**Loading cost.** `livekit-client` (about 530 kB) is imported only when a
session starts. A user who never speaks never downloads it.
