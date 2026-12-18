# 14 — Desktop Robot: Final Architecture

Status: **Approved for implementation** (2026-12-01)
Revision 8 (2026-12-02): the old stack (.NET service, React client, old voice worker) is removed;
the new backend is the default Compose stack and the worker registers as `mindos` (§7.6, §16, §17).
Revision 7 (2026-12-01): steps 6 and 7 built and verified end to end; this document now
describes the code as built (§6.2, §6.3, §6.11, §6.12, §7.6, §17, §19).
Revision 6 (2026-12-01): no sign-in needed to talk. Sign-in is asked for only when the user
wants to change a setting, and the request carries on after sign-in (§6.8, §8.2, ADR-D12).
Revision 5 (2026-12-01): no robot window. The robot is a frameless overlay drawn straight on the
desktop, with no window, frame, taskbar entry, tray icon or Alt+Tab entry (§6.6, ADR-D11).
Revision 4 (2026-12-01): frontend architecture (Atomic Design, feature folders, Lit, tokens,
accessibility) in §6; backend sections match the code as built.
Revision 3 (2026-12-01): the backend is **Python** — a modular monolith built with Clean
Architecture, DDD and vertical slices (§4, §7, ADR-D8). This replaces the .NET plan in revision 2.

Robot design: [robot-human-preview.png](../design/robot-human-preview.png) (states and walk) and
[robot-human-desktop.png](../design/robot-human-desktop.png) (real size on a desktop). The earlier
design is in [robot-preview.png](../design/robot-preview.png).

---

## 1. Summary

MindOS stops being a web page and becomes a **desktop companion**: a small chrome robot that sits
on top of every other window, starts with the computer, and is talked to like a person. There is
no browser tab and no dashboard. The screen shows the robot and nothing else until the user asks
for something.

**On the desktop there is only the robot.** No window, no frame, no title bar, no background, no
taskbar button, no tray icon and no Alt+Tab entry. The robot stands on top of everything,
bottom-right on first launch and then wherever the user last dragged it. Its speech bubble appears
next to it while it talks.

**Nobody has to sign in to talk.** Clicking the robot starts a conversation straight away. Sign-in
is needed only to *change a setting*, such as the AI model. When the user asks for one, the robot
checks whether they're signed in. If not, it says so and offers to open the sign-in dialog. Once
they've signed in, it carries on with what they asked for, in the same conversation.

Two dialogs exist, and they appear only when asked for:

1. **Sign-in dialog** — opens only when the user needs to sign in to change a setting, and
   agrees to it.
2. **Model configuration dialog** — opens only after the user gives permission. It selects
   Claude or Gemini, loads that provider's models into a dropdown, and stores the API key.
   Saving updates the database, and the next conversation uses the new model.

Both close themselves when their task is done, leaving the robot alone on the desktop again.

Behind it sits one Python backend (**`MindOs.Backend`**): a modular monolith with three modules
(Identity, AI Settings, Voice), PostgreSQL and Redis. The LiveKit voice worker joins it as a second
entry point of the same codebase.

## 2. Goals and non-goals

**Goals**

- One thing on screen: the robot. No browser needed.
- A natural spoken conversation from the first second, including before sign-in.
- No sign-in to talk. Sign-in happens just in time, only for actions that change a user's
  settings, and the original request resumes afterwards without restarting the conversation.
- Per-user AI configuration for **Claude (Anthropic)** and **Gemini (Google)**, with a live model
  list, saved to the database and used from the next conversation.
- Default model is `google/gemini-2.5-flash` on LiveKit Inference, used until a
  user saves something else.
- API keys never readable by a client, never in a token, never in a log.
- One backend language, one codebase, one set of building blocks. No duplicated logic.

**Non-goals (this release)**

- Missions. The feature and its dashboard are dropped. It can return later as its own module.
- macOS and Linux installers. Only Windows is built and tested.
- Providers other than Anthropic and Google. Each new one is a single adapter (§7.6).
- Auto-update.

## 3. Tech stack

**Desktop — `MindOs.Desktop`**

- **Electron** (current stable, pinned at implementation) — transparent, frameless,
  always-on-top windows; Chromium WebRTC for LiveKit; `safeStorage` (Windows DPAPI) for the
  refresh token.
- **electron-vite + Vite** — one build for main, preload and three renderer entry points.
- **TypeScript (strict)** with **JSDoc** on every exported symbol.
- **Lit 3** web components for an Atomic Design component library, **@preact/signals-core** for
  state, design tokens as CSS custom properties (§6).
- **livekit-client**, **zod** (IPC payload validation), **electron-builder** (NSIS installer).
- **Vitest** with happy-dom (unit, contract and layer-rule tests). Playwright for Electron and
  Storybook are planned, not yet set up (§6.12).

**Backend — `MindOs.Backend`** (one Python package, `mindos`, two entry points)

- **Python 3.13**, managed with **uv** (lockfile, reproducible installs).
- **FastAPI 0.165** on **uvicorn** — HTTP API, dependency injection, OpenAPI.
- **Pydantic v2** — request/response schemas and settings (`pydantic-settings`).
- **SQLAlchemy 2.1 (async)** + **asyncpg** on **PostgreSQL 16**; **Alembic** migrations.
- **redis-py (asyncio)** on **Redis 7** — cache, rate limits, one-time sign-in codes.
- **PyJWT** — access tokens and identity-provider ID token checks (JWKS).
- **cryptography** — AES-256-GCM envelope encryption of API keys.
- **httpx** — the one HTTP client for identity providers and model catalogs.
- **livekit-api** — room join tokens with agent dispatch.
- **LiveKit Agents 1.9** — the voice worker entry point (Silero VAD, turn detector, adaptive
  barge-in, BVC noise cancellation; Deepgram Nova-3 STT and Cartesia Sonic-2 TTS through LiveKit
  Inference; LLM through the user's provider).
- **OpenTelemetry** + standard `logging` with JSON output.
- Quality: **Ruff** (lint + format), **mypy `--strict`**, **pytest** + **pytest-asyncio**,
  Google-style **docstrings** on every public module, class and function.

**Infrastructure**

- Docker Compose project `mindos`: `postgres`, `redis`, `migrate`, `api`, `voice`. The `api` and
  `voice` services use the same image with different commands.
- LiveKit Cloud (or self-hosted LiveKit) for media.
- GitHub Actions: backend lint/type/test, desktop lint/typecheck/test/package.

## 4. Architectural style

Four ideas, each solving a different problem:

- **Modular monolith** — one deployable, one database, split into **modules** that own their data
  and talk only through public contracts. Cheap to run and debug like a monolith; can be split
  later because the seams already exist.
- **Clean Architecture** — inside a module, dependencies point inwards:
  `presentation → application → domain`, and `infrastructure → application/domain`. The domain
  imports nothing from FastAPI, SQLAlchemy or any SDK.
- **DDD** — each module is a bounded context with aggregates that protect their own invariants
  (`User`, `AiConfiguration`, `VoiceSession`). State changes go through aggregate methods, never
  through setters.
- **Vertical slices** — the application layer is organised by **use case**, not by technical
  type. Everything for one use case (request, response, handler, validator, route) lives in one
  folder, so adding a feature means adding a folder rather than editing five layers.

### 4.1 Dependency rule

```mermaid
flowchart TB
    subgraph Module["One module (e.g. ai_settings)"]
        P["presentation<br/>FastAPI routers per slice"]
        A["application<br/>use-case slices · ports"]
        D["domain<br/>aggregates · value objects · errors"]
        I["infrastructure<br/>SQLAlchemy models · repositories · adapters"]
    end
    SK["shared kernel<br/>generic building blocks"]
    BS["bootstrap<br/>composition root"]

    P --> A
    A --> D
    I --> A
    I --> D
    P --> SK
    A --> SK
    D --> SK
    I --> SK
    BS --> P
    BS --> I
```

Enforced in CI with an import-linter contract: `domain` may import only `shared.domain`;
`application` may not import `infrastructure` or `presentation`; one module may import another
only through its `contracts` package.

### 4.2 Modules

```mermaid
flowchart LR
    subgraph Backend["mindos (one process per entry point)"]
        ID["identity<br/>users · sessions · desktop sign-in"]
        AI["ai_settings<br/>provider · model · encrypted keys · catalogs"]
        VO["voice<br/>sessions · guest sessions · LiveKit · telemetry"]
        SK["shared kernel"]
    end
    VO -- "ai_settings.contracts<br/>ResolveModelBinding" --> AI
    ID -- "provides CurrentUser +<br/>AccessTokenVerifier" --> SK
    ID --> SK
    AI --> SK
    VO --> SK
```

- **identity** — external sign-in (Google, Microsoft), the desktop PKCE broker, access/refresh
  tokens, revocation, current user.
- **ai_settings** — the user's provider and model, encrypted provider keys, live model catalogs,
  and resolving which model a conversation runs on.
- **voice** — signed-in and guest voice sessions, LiveKit grants and dispatch, worker telemetry,
  and the stale-session sweeper.

Modules never share tables and never import each other's internals. Cross-module calls go through
the owning module's `contracts.py`, as messages sent through the mediator. The caller's identity
(`CurrentUser`, `AccessTokenVerifier`) is a shared-kernel port the identity module implements, so
no module imports identity at all.

### 4.3 Anatomy of a slice

```mermaid
flowchart LR
    R["route.py<br/>HTTP in/out only"] --> M["Mediator.send(command)"]
    M --> PB["pipeline<br/>logging → validation → transaction"]
    PB --> H["handler.py<br/>orchestrates the use case"]
    H --> AG["aggregate methods<br/>(domain rules)"]
    H --> PO["ports<br/>Repository · Cipher · Catalog"]
    PO -.implemented by.-> INF["infrastructure adapters"]
    H --> RES["Result[T]"]
    RES --> R
```

A route never contains business logic. It turns HTTP into a command or query, sends it through the
mediator, and maps the `Result` to an HTTP response with one shared helper.

## 5. System context

```mermaid
flowchart LR
    U((User))
    subgraph PC["User's Windows PC"]
        R["Robot<br/>(frameless overlay)"]
        L["Sign-in dialog"]
        M["Model config dialog"]
        MAIN["Electron main<br/>overlay · dialogs · IPC · DPAPI"]
        BR["System browser<br/>(sign-in only)"]
    end
    subgraph Backend["MindOs.Backend (Docker Compose)"]
        API["api<br/>FastAPI · uvicorn"]
        VW["voice<br/>LiveKit Agents worker"]
        PG[("PostgreSQL 16")]
        RD[("Redis 7")]
    end
    LK["LiveKit<br/>media + RPC"]
    LKI["LiveKit Inference<br/>STT · TTS"]
    GEM["Gemini API"]
    ANT["Anthropic API"]
    IDP["Google / Microsoft<br/>identity"]

    U -- voice --> R
    R & L & M <-- IPC --> MAIN
    MAIN -- opens --> BR
    BR <--> IDP
    BR -- "mindos:// deep link" --> MAIN
    R & L & M -- HTTPS --> API
    R <-- "WebRTC audio + RPC" --> LK
    LK <--> VW
    VW --> LKI
    VW -- LLM --> GEM & ANT
    API --> PG & RD
    VW --> PG & RD
    API -- "catalog · key check" --> GEM & ANT
    API -- "token exchange · JWKS" --> IDP
```

The worker reads the session's model binding and writes telemetry through the **same use cases**
the API uses, in-process. There is no internal HTTP between them (ADR-D5).

## 6. Desktop client — `MindOs.Desktop`

The client is not an app with windows. It is **a robot on the desktop**, plus two short dialogs
that appear on demand. The architecture optimises for:
- a robot that is always on screen, never looks like a window, and must never feel slow or heavy,
- two short, task-focused dialogs (sign-in, model configuration) that must be accessible and
  hard to get wrong,
- one component library shared by the robot and both dialogs, so the product looks and behaves
  the same everywhere.

The pattern combines four ideas:

- **Atomic Design** for the visual layer (atoms → molecules → organisms → templates → pages).
- **Feature folders** for behaviour (state, API calls, orchestration), kept headless.
- **Container/presentational split**: design-system components take properties and emit
  events; pages connect them to feature stores.
- **Unidirectional data flow**: store → page → components → events → feature action → store.

### 6.1 Process model

```mermaid
flowchart LR
    subgraph Main["Main process (trusted · Node.js)"]
        LC["app/lifecycle"]
        WF["windows/window-factory<br/>(the only BrowserWindow creator)"]
        AUTH["auth/<br/>pkce · deep-link · token-store (DPAPI)"]
        IPC["ipc/register-handlers<br/>(zod-validated)"]
        MENU["menu/robot-menu<br/>(right-click on the robot)"]
    end
    PRE["preload<br/>contextBridge → window.mindos"]
    subgraph Renderers["Renderers (sandboxed)"]
        R["robot overlay"]
        L["sign-in dialog"]
        M["model-config dialog"]
    end
    Main <-- "typed IPC (shared/ipc-contract.ts)" --> PRE
    PRE --> R & L & M
```

- **Main process** — the robot overlay and the two dialogs, the robot's right-click menu, the
  global shortcut, the `mindos://` protocol, the DPAPI-encrypted refresh token,
  robot position. Never renders remote content.
- **Preload** — exposes one frozen, typed `window.mindos` API. Nothing else crosses.
- **Renderers** — `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP with
  `connect-src` limited to the API and LiveKit hosts, loaded from `app://` (never `file://`).

### 6.2 UI technology

- **Lit 3 web components** for the component library (about 6 KB gzipped). They give native
  custom elements, scoped styles through Shadow DOM, reactive properties and no virtual DOM,
  which suits a small, long-running, always-on-top robot overlay. Components are framework-agnostic
  standards, so the library outlives any framework choice (ADR-D2).
- **`@preact/signals-core`** (about 2 KB) for state: fine-grained reactivity without a store
  framework. Each feature owns its signals; pages subscribe.
- **A hand-written typed state machine** for the robot (§6.6). There are six states and a dozen
  transitions; a library like XState (~15 KB) isn't worth it at that size.
- **Design tokens as CSS custom properties**, inherited through Shadow DOM, so theming is one
  stylesheet.
- **`zod/mini`** (the tree-shakable build) validates agent commands in the renderer; the main
  process uses full zod for IPC payloads. Measured robot first load: about 32 KB gzipped,
  excluding `livekit-client`, which loads only when a conversation starts.
- **The main process makes every backend call** (`main/api/api-proxy.ts`) through an allow-list
  of routes. Renderers never hold an access or refresh token, and no CORS is involved.
- Storybook as a component catalogue is planned, not yet set up.

### 6.3 Folder structure

As built:

```
MindOs.Desktop/
  package.json · electron.vite.config.mts · vitest.config.mts · electron-builder.yml
  eslint.config.mjs · tsconfig.{json,base.json,node.json,web.json}
  src/
    shared/                           imported by main, preload and renderer
      desktop-protocol.ts             agent RPC contract + action catalogue (zod/mini)
      ipc-contract.ts                 IPC payload schemas, API allow-list, shared types (zod)
      ipc-channels.ts                 channel names only, dependency-free (the sandboxed preload
                                      can't load node_modules)
    main/                             Electron main process
      index.ts                        single-instance lock, mindos:// protocol, mic permission,
                                      global Ctrl+Shift+M, wiring
      config.ts                       API base URL (MINDOS_API_URL), dev/prod
      windows/window-factory.ts       the only BrowserWindow creator: sandbox, isolation, no nav
      windows/app-protocol.ts         serves the renderer on app://mindos/ (path-traversal safe)
      windows/robot-overlay.ts        frameless transparent surface, fit-to-content, click-through,
                                      drag, display clamping, corners
      windows/dialogs.ts              sign-in and model-config dialogs (one of each, reason via URL)
      auth/pkce.ts                    PKCE pair and random tokens
      auth/token-store.ts             refresh token via async safeStorage (DPAPI), re-encrypts on rotation
      auth/auth-session.ts            browser sign-in, deep-link exchange, rotation, sign-out
      api/api-proxy.ts                allow-listed backend calls with bearer + device id, 401 retry
      ipc/register-handlers.ts        every handler: sender check + schema validation
      menu/robot-menu.ts              right-click menu: Talk · AI settings · Sign in/out · Hide · Quit
      platform/geometry.ts            pure: clamp, corners, surface growth (unit-tested)
      platform/position-store.ts      robot.json (debounced)
      platform/device-id.ts           per-install id for guest conversations
    preload/
      api.ts                          the MindosBridge type (window.mindos)
      index.ts                        contextBridge, frozen
    renderer/
      robot.html · sign-in.html · model-config.html     entries, each with a strict CSP
      app/{robot,sign-in,model-config}/main.ts          load tokens, mount the page
      design-system/                  PRESENTATIONAL ONLY: properties in, events out
        tokens/tokens.css             colour · space · radius · type · motion · focus · targets,
                                      light/dark, reduced motion
        foundations/mos-element.ts    base styles: box model, focus ring
        foundations/events.ts         emit<T>(): typed, composed CustomEvents
        atoms/                        mos-button · mos-spinner · mos-badge
        molecules/                    mos-select-field · mos-secret-field · mos-speech-bubble
        organisms/                    mos-robot · mos-sign-in-panel · mos-model-config-form
        templates/                    mos-robot-overlay · mos-dialog
      features/                       HEADLESS: state, API calls, orchestration — no markup
        robot/                        robot-machine.ts (pure) · robot.store.ts · drag-controller.ts
        voice/                        live-session.ts (from the former web client) · voice-controller.ts
                                      (guest/signed-in start, claim) · desktop-tools.ts
        access/                       access-gate.ts · pending-intent.ts (§6.8)
        auth/                         auth.store.ts
        model-config/                 model-config.store.ts · model-config.validation.ts
      pages/                          CONTAINERS: robot-page.ts · sign-in-page.ts ·
                                      model-config-page.ts
      core/                           api-client.ts (via the bridge) · strings.ts · announce.ts ·
                                      async-state.ts
  tests/unit/                         contract, robot machine, access gate, geometry, drag,
                                      IPC allow-list, key format, layer rules (60 tests)
```

Components are one file each (template, styles and docs together); the folder-per-component
layout with colocated stories comes with Storybook.

### 6.4 Layer rules

```mermaid
flowchart TB
    APP["app/<br/>surface entry points"] --> PAGES
    PAGES["pages/<br/>containers"] --> TPL & FEAT
    TPL["templates"] --> ORG["organisms"] --> MOL["molecules"] --> ATM["atoms"] --> TOK["tokens · foundations"]
    FEAT["features/<br/>headless state + API"] --> CORE["core/"]
    PAGES --> CORE
    FEAT --> SH["shared/ (ipc-contract)"]
```

- **The design system never imports `features/`, `pages/` or `core/`.** Components are pure:
  properties in, typed `CustomEvent`s out. That makes every component renderable in Storybook
  with no backend, and reusable in any future dialog.
- **Features never import the design system.** State and logic are testable without a DOM.
- **Only pages import both.** A page subscribes to feature signals, sets component properties,
  and maps component events to feature actions.
- **Each atomic level may import only levels below it** (an atom never uses a molecule).
- Enforced by `tests/unit/architecture.test.ts`, which reads every renderer import and fails on
  a layer violation. It runs in CI with the other tests.

### 6.5 Data flow

```mermaid
sequenceDiagram
    participant C as mos-model-config-form (organism)
    participant P as model-config-page (container)
    participant F as model-config feature (store + api)
    participant API as MindOs.Backend

    C->>P: event "mos-load-models" {provider, apiKey}
    P->>F: loadModels(provider, apiKey)
    F->>F: status = "loading"
    F->>API: POST /api/ai/models
    API-->>F: {models} | ProblemDetails
    F->>F: models = ... / error = ...
    F-->>P: signals change
    P-->>C: .models, .status, .error properties
```

The form never fetches; the store never touches the DOM. Every async action exposes
`status: idle | loading | success | error`, so every component renders all four states the same
way.

### 6.6 The robot on the desktop (no window)

**What the user sees:** the robot, standing on the desktop over whatever is open, and nothing
else. There's no frame, title bar, background, shadow box, taskbar button, tray icon or Alt+Tab
entry. It looks like a sticker that's alive, not like an app.

**How it's drawn:** Electron can only draw through a native surface, so the robot is rendered
into one that has no visible trace. It's a technical carrier, not a window the user ever sees:

- `transparent: true`, `frame: false`, `hasShadow: false`, `backgroundColor: '#00000000'`,
  `thickFrame: false`. Every pixel outside the robot is fully transparent.
- `skipTaskbar: true`; `type: 'toolbar'` keeps it out of Alt+Tab and Task View on Windows.
- `alwaysOnTop: true` at level `'screen-saver'`, so it stays above maximised and full-screen apps.
  It hides itself while a full-screen video or game is in the foreground, and comes back after.
- `focusable: false` and `showInactive()`. It never steals focus from what the user is typing
  in. It becomes focusable only while the user is interacting with it (click, keyboard
  shortcut), then gives focus back.
- `resizable: false`, `movable: false` (movement is the app's own drag), no menu bar.
- **Fit to content:** the surface is exactly the robot's size (about 110×130 px). While the
  speech bubble shows, it grows towards the screen's open side to fit the bubble, then shrinks
  back. No invisible area is ever left sitting over the desktop.
- **Click-through everywhere except the robot's own pixels:** with
  `setIgnoreMouseEvents(true, { forward: true })`, toggled by hit-testing the robot's SVG
  outline, clicks on the transparent corners reach the app behind.

**Interaction**

- **Click** the robot to talk. **Drag** it anywhere, on any monitor: a pointer that moves less
  than 4 px before release is a click; anything more is a drag driven by the main process from
  pointer deltas.
- **Right-click** opens the robot's menu: Talk, Model settings, Sign in / Sign out, Hide (until
  `Ctrl + Shift + M`), Quit. This replaces a tray icon, so nothing but the robot is ever on screen.
- Position saved to `userData/robot.json` (debounced 300 ms), and clamped to a visible work area
  on launch and when a display is removed. First launch: bottom-right, 24 px above the taskbar.
- The speech bubble shows the last agent line; it hides after 6 s, or on `Esc`.

**State machine** (`features/robot/robot-machine.ts`)

```mermaid
stateDiagram-v2
    [*] --> Offline
    Offline --> Idle: API reachable
    Idle --> Connecting: click / app start
    Connecting --> Listening: room joined
    Connecting --> Error: grant or join failed
    Listening --> Hearing: user speech
    Hearing --> Thinking: end of turn
    Thinking --> Speaking: first audio
    Speaking --> Listening: reply finished
    Speaking --> Hearing: barge-in
    Listening --> Idle: session ended
    Error --> Idle: retry with backoff
    Idle --> Offline: API unreachable
```

**Visual states** (approved design)

A cartoon person whose ear discs, chest light and soles take the state's colour.

- Idle — cyan, arms down, 5 s blink cycle.
- Listening / Hearing — a hand to the ear; nods while the user speaks.
- Thinking — amber, a hand to the chin, glancing up.
- Speaking — green. The lips follow the sound of the agent's voice (`features/voice/mouth-shape.ts`
  reads loudness and brightness from its audio track; the thinking sound is ignored). The hands
  gesture in time with it, weight shifts between the legs, and a conversation opens with a wave.
- Error / Offline — red lights, worried brows, open hands.

The joints are computed in `design-system/foundations/robot-rig.ts` and drawn as SVG by
`mos-robot`. Frames are drawn only while something moves, so an idle robot costs only its blink.
With `prefers-reduced-motion` each state is a still pose.

**Calling it by name** (`main/platform/wake-word.ts`)

- "Hi MindOS", "Hey Minds", or just "Hi" or "Hello" on its own starts a conversation, with no click.
- Windows' own offline speech recogniser listens in a helper process. Nothing it hears leaves the
  computer; audio is sent only once a conversation has started.
- It reports even the matches it's unsure of, and the helper's own thresholds decide (0.4 for a
  name, 0.6 for a bare "hi"). On its own it dropped about half the calls made with an accent.
- It stops, and releases the microphone, during a conversation, while the robot is hidden and
  while the screen is locked. The robot's menu turns it off ("Answer to “Hi MindOS”").
- It needs Windows' English (US) speech recogniser. Without it, or without a microphone, the robot
  is started by a click as before.

**Walking**

- `move_robot` walks to a named place (corners, edges, centre, beside the mouse pointer), a short
  way in a direction, or any point given in percent of the work area.
- The main process moves the surface in a straight line at 170 px/s, faster for long distances so
  no walk takes more than 7 s, and tells the page which way to face and how fast to step.
- The agent is answered as the robot sets off. Dragging, hiding or a display change stops the
  walk; a new command replaces it. With reduced motion the robot goes there directly.

**Acting things out** (`design-system/foundations/robot-acts.ts`)

- `do_activity` acts out one of the contract's `activities` (dance, sing, jump, roll, sleep, eat,
  play the guitar...); `stop` ends it. The agent picks the closest one for anything not listed.
- An act is a pose for every moment plus its props (`robot-props.ts`). `mos-robot` plays it over the
  conversation's own look, then returns to that look by itself. The lips still follow the voice.
- The robot shrinks a little to jump, roll or lie down, so it stays inside its own surface.
- Walking or another activity replaces an act. The user's voice ends sleeping and meditating, and a
  song ends when the voice does. The agent makes up its own songs and never sings real lyrics.
- With reduced motion an act is one still pose.

### 6.7 Sign-in and model configuration dialogs

- **Native-feeling Windows dialogs**: Segoe UI Variable, a Mica-like surface, 8 px corner radius,
  the system accent for focus. They should feel like part of Windows, not a web page in a frame.
- **One task per dialog.** No navigation, no tabs. The primary action is always bottom-right;
  Cancel always sits next to it.
- **Sign-in dialog** (420×520) — opened only by the access gate (§6.8). Its heading says why,
  for example "Sign in to change AI settings". Provider buttons come from
  `GET /api/auth/providers`. A button opens the system browser (ADR-D3), the dialog shows
  "Waiting for you to finish signing in in your browser…" with a Cancel, then closes itself on
  success and hands back to the action that needed it.
- **Model configuration dialog** (480×560), with progressive disclosure:
  1. Provider (Claude / Gemini), with a "key saved" badge per provider.
  2. API key: masked, with a reveal toggle. "Saved ✓ — leave blank to keep" when one exists.
     The format is checked as the user types (`AIza…`, `sk-ant-…`) before any network call.
  3. **Load models** button → model dropdown, which appears only once models are loaded.
  4. Save / Cancel. Save stays disabled until a model is selected.

  States: loading (skeleton dropdown), empty ("No chat models for this key"), invalid key (inline
  error on the key field), provider down (banner with Retry), saved (toast, then close).

### 6.8 Sign-in on demand: gated actions

Talking never needs sign-in. Only actions that **change something stored for the user** do. The
robot treats this like a polite person would: it says why, offers to help, and then finishes the
job.

**Every action is declared once**, in `features/access/action-catalog.ts`:

```ts
/** Every action the robot can take, from voice, the right-click menu or the keyboard. */
export const actions = {
  talk:            { access: 'open' },
  hideRobot:       { access: 'open' },
  moveRobot:       { access: 'open' },
  openSignIn:      { access: 'open' },
  openAiSettings:  { access: 'signedIn', reason: 'change AI settings' },
  signOut:         { access: 'signedIn', reason: 'sign out' },
} as const satisfies Record<string, ActionPolicy>;
```

A future setting is one line here, and voice, the menu and the keyboard all get the same rule.

**The flow** (`access-gate.ts`), used by every entry point:

1. **Signed in** → run the action now.
2. **Not signed in** → don't run it. Store it as the *pending intent* (5-minute expiry), and tell
   the caller `sign_in_required` with the reason.
3. The robot asks: *"You need to sign in first to change AI settings. Shall I open the sign-in
   window?"* (from the right-click menu, the same question appears in the speech bubble with
   Yes / Not now).
4. **Yes** → open the sign-in dialog, headed with the reason. **No** → clear the intent; the robot
   says *"No problem."* and the conversation goes on.
5. **Sign-in succeeds** → the desktop claims the conversation
   (`POST /api/voice/sessions/{id}/claim`), tells the agent (`auth_changed`), and **resumes the
   pending intent**: the AI settings dialog opens, and the robot says *"You're signed in. Opening
   AI settings now."*
6. **Sign-in cancelled or failed** → clear the intent; the robot says it can try again any time.

**Who enforces what** (defence in depth; the conversation layer is never the only check):

- **Agent (voice worker)** — knows each tool's access level from the same catalogue (shared
  through `contracts/voice-protocol.examples.json`). For a guest it doesn't attempt a gated tool
  blindly: it asks the sign-in question itself, so the conversation sounds natural.
- **Desktop (`access-gate.ts`)** — the authority on the client. Every agent RPC and menu click goes
  through the gate, so a gated dialog can't open without a session, whatever the agent says.
- **Backend** — the final authority. Every settings endpoint needs a bearer token, and returns
  `401 auth.required` without one.

**Conversation continuity.** Signing in doesn't hang up. The guest session is *claimed*: same room,
same agent, same conversation history. From that moment the agent has the signed-in tools. The
user's own model (if they've chosen one) applies from the next conversation.

### 6.9 Design tokens

```css
:root {
  /* Brand — from the approved robot */
  --mos-color-accent: hsl(187 85% 53%);   /* idle / listening */
  --mos-color-think:  hsl(43 96% 56%);
  --mos-color-speak:  hsl(142 69% 58%);
  --mos-color-danger: hsl(0 84% 62%);
  /* Surfaces and text — light/dark sets in themes.css */
  --mos-surface-1: ...; --mos-surface-2: ...; --mos-text: ...; --mos-text-muted: ...;
  /* 4 px base grid */
  --mos-space-1: 4px; --mos-space-2: 8px; --mos-space-3: 12px; --mos-space-4: 16px; --mos-space-6: 24px;
  --mos-radius-sm: 4px; --mos-radius-md: 8px; --mos-radius-pill: 999px;
  --mos-font: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  --mos-motion-fast: 120ms; --mos-motion-base: 200ms; --mos-ease-out: cubic-bezier(.16,1,.3,1);
  --mos-focus-ring: 0 0 0 2px var(--mos-surface-1), 0 0 0 4px var(--mos-color-accent);
}
@media (prefers-reduced-motion: reduce) { :root { --mos-motion-fast: 0ms; --mos-motion-base: 0ms; } }
@media (forced-colors: active) { /* system colours only; the robot keeps a visible outline */ }
```

Components use tokens only. (A Stylelint rule to enforce it is planned; today it's a review rule.)

### 6.10 Accessibility and interaction (WCAG 2.2 AA)

- **Keyboard**: the robot is a focusable `role="button"` ("Talk to MindOS"). `Space`/`Enter`
  talks, `Esc` dismisses the bubble, `Shift + arrow keys` nudge its position by 16 px. A global
  shortcut (`Ctrl + Shift + M`) summons it.
- **Screen readers**: robot state changes and agent lines are announced through one polite live
  region (`core/announce.ts`). Errors are announced assertively.
- **Forms**: every control has a visible label; errors are tied by `aria-describedby` and get
  focus on submit; nothing relies on colour alone (each state also has an icon or text).
- **Targets** of at least 32×32 px in dialogs; the robot's hit area is at least 64×64 px.
- **Contrast** of 4.5:1 for text, 3:1 for UI parts. Automated axe checks arrive with the
  Playwright suite (§6.12).
- **Voice permission rule**: actions that change something (open settings, sign out) always need
  a spoken or clicked confirmation, and sign-in when they're gated (§6.8). The robot never acts
  on a guess.

### 6.11 IPC contract

Defined in `shared/ipc-channels.ts` (names) and `shared/ipc-contract.ts` (schemas):

- Invoke (renderer asks): `api:request {method, path, body?}` (allow-listed; the main process adds
  the session), `device:id`, `auth:state`, `auth:start {provider}`, `auth:cancel`,
  `auth:sign-out`, `dialog:open {dialog, reason?}` (refused for model-config without a session).
- Send (renderer tells): `robot:drag-start`, `robot:drag-move {dx, dy}`, `robot:drag-end`,
  `robot:set-hit-test {inside}`, `robot:bubble {open, width, height}`, `robot:context-menu`,
  `robot:hide`, `robot:move {place | direction | x, y}`, `robot:conversation {active}`, `dialog:close-self`, `config:saved`.
- Push (main tells): `auth:changed {signedIn, userName?}`, `auth:sign-in-ended {outcome}`,
  `robot:layout {anchor}`, `robot:walk {facing, speed} | null`, `robot:wake`, `robot:menu-action`, `config:saved`.

Renderers only ever see `{signedIn, userName}`. Every payload is validated with zod in the main
process, and the sender must be one of the app's own windows.

### 6.12 Frontend quality gate

In CI today (`.github/workflows/ci.yml`, job `desktop`):

- `tsc --noEmit` for both projects (strict, `noUncheckedIndexedAccess`), ESLint
  (typescript-eslint type-checked rules, eslint-plugin-lit).
- Vitest: 60 tests, including the contract test against `contracts/desktop-protocol.json` and
  the layer-rule test.
- Production build, and the bundle budget: robot first load under 60 KB gzipped (measured about
  32 KB).
- JSDoc on every exported symbol and on every component's properties and events.

Verified by hand during step 7 (over the DevTools protocol, no microphone): the robot renders on
a transparent 140×160 surface and stays idle with no input; the menu's "AI settings" as a guest
shows the sign-in question with Yes / Not now; the surface grows left to fit the bubble without
moving the robot; Yes opens the sign-in dialog with the reason; the packaged app loads from its
archive.

Planned: Playwright for Electron (launch, drag, relaunch, mocked sign-in and settings, axe,
screenshots of every robot state), Storybook, Stylelint for tokens.

## 7. Backend — `MindOs.Backend`

### 7.1 Folder structure

Every use case is a folder. Every file has one reason to change. (This tree is the code as built.)

```
MindOs.Backend/
  pyproject.toml                       deps, ruff, mypy, pytest, import-linter contracts
  uv.lock · alembic.ini · Dockerfile · README.md
  migrations/
    env.py                             async Alembic env; plain SQLAlchemy types only
    versions/0001_initial_schema.py
  src/mindos/
    bootstrap/                         composition root: the only package that knows every module
      settings.py                      AppSettings (pydantic-settings), one object for all config
      container.py                     builds shared services, registers every module
      api.py                           create_app(): middleware, error handlers, health, sweeper
      migrate.py                       create database if missing, then alembic upgrade head
      logging.py                       JSON logs with secret redaction
      worker.py                        voice worker entry point: warm-up, per-job container
    shared/                            shared kernel: generic, module-agnostic
      domain/
        entity.py                      Entity[TId], AggregateRoot[TId] (domain events)
        result.py                      Result[T], Error, ErrorKind
        events.py                      DomainEvent
        clock.py                       Clock protocol
      application/
        dto.py                         Dto: camelCase, frozen Pydantic base for every DTO and message
        messages.py                    Command[TResult], Query[TResult]
        handler.py                     Handler[TMessage, TResult]
        mediator.py                    Mediator[S]: one factory per message, runs the pipeline
        pipeline.py                    Logging → Validation → Transaction behaviours
        validator.py                   Validator[TMessage], ValidatorRegistry
        repository.py                  Repository[TAggregate, TId] protocol
        unit_of_work.py                UnitOfWork, HandlerScope protocols
        ports.py                       Cache, RateLimiter, SecretCipher, CurrentUser, AccessTokenVerifier
      infrastructure/
        database.py                    metadata, mapper registry, UtcDateTime, text_enum, SqlScope
        sqlalchemy_repository.py       SqlAlchemyRepository[TAggregate, TId]: written once
        unit_of_work.py                commit, then publish domain events
        module_context.py              what a module receives when it registers
        redis_cache.py                 typed cache (TypeAdapter) with atomic take()
        redis_rate_limiter.py          fixed window with an accurate Retry-After
        envelope_cipher.py             AES-256-GCM envelope encryption, key rotation
        http_client.py                 the one httpx.AsyncClient
        system_clock.py
      presentation/
        responses.py                   respond(Result) and problem_response(): the only HTTP mapping
        dependencies.py                MediatorDep, UserDep, OptionalUserDep
        rate_limit.py                  rate_limited(name, limit, window, key=...)
        schemas.py                     ProblemDetails (RFC 9457)
    modules/
      identity/
        domain/                        user.py (User + ExternalAccount) · user_session.py · auth_provider.py · errors.py
        application/
          ports.py · config.py · dtos.py · pending.py · secrets.py · session_starter.py
          features/
            list_providers/            query.py · handler.py · route.py
            start_desktop_sign_in/     command.py · handler.py · route.py
            complete_provider_callback/command.py · handler.py · route.py
            exchange_desktop_code/     command.py · handler.py · route.py
            refresh_session/           command.py · handler.py · route.py
            sign_out/                  command.py · handler.py · route.py
            get_current_user/          query.py · handler.py · route.py
        infrastructure/
          models.py                    tables + imperative mapping of User, ExternalAccount, UserSession
          repositories.py              SqlUserRepository, SqlUserSessionRepository (a few lines each)
          oidc_gateway.py              one OIDC adapter; Google and Microsoft are configuration
          jwt_tokens.py                issues and verifies access tokens
        module.py                      register(): handlers + router + token verifier
      ai_settings/
        contracts.py                   ResolveModelBinding + binding types (for voice)
        domain/                        ai_configuration.py · provider_key.py · model_binding.py · ai_provider.py · errors.py
        application/
          ports.py · config.py · dtos.py
          key_resolver.py              supplied → stored → service default, used by every slice
          key_format.py                one validator for every request that carries a key
          features/
            get_ai_settings/           query.py · handler.py · route.py
            list_available_models/     query.py · handler.py · route.py
            save_ai_settings/          command.py · handler.py · route.py
            resolve_model_binding/     query.py · handler.py          (in-process only)
        infrastructure/
          models.py · repositories.py
          catalogs/base_catalog.py     BaseModelCatalog: fetch → map errors → filter → sort → cache
          catalogs/gemini_catalog.py   URL, headers, parse: nothing else
          catalogs/anthropic_catalog.py
        module.py
      voice/
        contracts.py                   RecordVoiceTurn, EndVoiceSession, SweepStaleSessions
        domain/                        voice_session.py · voice_turn.py · session_mode.py · errors.py
        application/
          ports.py · config.py · dtos.py
          session_grants.py            builds the join grant for both start slices
          session_access.py            load_owned_session() for every slice acting on a session
          features/
            get_voice_availability/    query.py · handler.py · route.py
            start_voice_session/       command.py · handler.py · route.py
            start_guest_session/       command.py · handler.py · route.py
            claim_voice_session/       command.py · handler.py · route.py
            get_session_owner/         query.py · handler.py           (worker, in-process)
            mark_session_active/       command.py · handler.py · route.py
            end_voice_session/         command.py · handler.py · route.py
            record_voice_turn/         command.py · handler.py          (worker, in-process)
            sweep_stale_sessions/      command.py · handler.py          (background task)
        infrastructure/
          models.py · repositories.py · livekit_transport.py
        agent/                         the conversation, run by the worker
          protocol.py                  desktop RPC contract + action catalogue
          desktop.py                   DesktopBridge: commands out, auth events in
          assistant.py                 the agent and its tools (gated per call)
          persona.py                   system prompt, greeting, sign-in acknowledgement
          pipeline.py                  speech pipeline, model factory, fallback, VAD
          metadata.py                  dispatch metadata (never a secret)
        module.py
  tests/
    fakes.py                           InMemoryRepository[T], FakeClock, FakeCache, ... written once
    unit/                              domain + handlers with fakes
    integration/                       the real app over HTTP on SQLite, external APIs mocked
    architecture/                      import-linter contracts as a test
```

When logic is needed by more than one slice in a module, it gets one file at the
`application/` level (`key_resolver.py`, `session_grants.py`, `session_access.py`,
`session_starter.py`), never a copy per slice.

### 7.2 Shared kernel: the generic building blocks

Written once, used by every module. A new slice needs only a message, a handler and a route.

```python
class Entity[TId]:
    """Identity-based equality. Domain classes are plain Python (no ORM imports)."""

class AggregateRoot[TId](Entity[TId]):
    """Consistency boundary. Collects domain events until the unit of work commits."""
    def _raise(self, event: DomainEvent) -> None: ...
    def pull_events(self) -> list[DomainEvent]: ...

@dataclass(frozen=True, slots=True)
class Result[T]:
    """Success with a value, or failure with an Error. Expected failures never raise."""
    @staticmethod
    def ok[V](value: V) -> Result[V]: ...
    @staticmethod
    def fail[V](error: Error) -> Result[V]: ...

class Dto(BaseModel):            # camelCase on the wire, frozen, from_attributes
class Command[TResult]: ...      # messages are Dto + Command/Query:
class Query[TResult]: ...        #   class SaveAiSettings(SaveAiSettingsRequest, Command[None]): user_id: UUID

class Handler[TMessage, TResult](ABC):
    async def handle(self, message: TMessage) -> Result[TResult]: ...

class Mediator[S: HandlerScope]:
    def register[R](self, message_type: type[Command[R]] | type[Query[R]],
                    factory: Callable[[S], Handler[Any, R]]) -> None: ...
    async def send[R](self, message: Command[R] | Query[R]) -> Result[R]: ...

class SqlAlchemyRepository[TAggregate, TId]:
    """get/add/remove plus _first(*criteria) and _all(*criteria, limit) — implemented once.
    A module repository sets `aggregate_type` and adds its one or two lookups."""
```

**Messages are their own request schemas.** A command's HTTP body is a `Dto` (for example
`SaveAiSettingsRequest`), and the command extends it with the server-supplied fields
(`user_id`). Field constraints are declared once and enforced the same way whether the call
comes over HTTP or in-process from the worker.

**Imperative ORM mapping.** Each module's `infrastructure/models.py` declares its tables and
maps the plain domain classes onto them. There are no mapper classes and no second "model"
hierarchy, so the generic repository works for every aggregate unchanged.

Rules that keep it duplication-free:

- **One response mapper** (`respond`) turns every `Result` into JSON, 204 or RFC 9457
  ProblemDetails, choosing the status from `ErrorKind`. Exception handlers map validation errors,
  `ProblemError` from dependencies and unhandled errors to the same shape.
- **Cross-cutting concerns live in pipeline behaviours**, not handlers. Commands commit on
  success and roll back otherwise; queries never commit.
- **One generic repository, one generic catalog, one generic OIDC adapter, one rate-limit
  dependency factory**, each specialised by configuration or a few overridden members.
- **One fakes module for tests** (`InMemoryRepository[T]`, `FakeClock`, `FakeCache`,
  `FakeCatalog`, `FakeTransport`).

### 7.3 Request pipeline

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant MW as Middleware<br/>(request id · CORS · tracing)
    participant RT as Slice route
    participant DEP as Dependencies<br/>(auth · rate limit)
    participant MED as Mediator
    participant LOG as LoggingBehavior
    participant VAL as ValidationBehavior
    participant TX as TransactionBehavior
    participant H as Handler
    participant UOW as UnitOfWork

    C->>MW: HTTP request
    MW->>RT: route match
    RT->>DEP: resolve CurrentUser, check rate limit
    RT->>MED: send(Command)
    MED->>LOG: start span + structured log
    LOG->>VAL: validator for the message, if any
    VAL->>TX: valid
    TX->>H: handle()
    H->>UOW: repositories + aggregate methods
    TX->>UOW: commit (commands only), then publish domain events
    H-->>RT: Result[T]
    RT-->>C: result_to_response(Result)
```

### 7.4 Module: Identity

**Aggregates**

- `User` — id, email, display name, `external_accounts` (provider + subject), `created_at`.
  Invariant: a provider subject belongs to exactly one user.
- `UserSession` — a refresh-token family: hashed current token, expiry, last seen, `revoked_at`
  and reason. `rotate()` replaces the token. Presenting an already-rotated token revokes the whole
  family (reuse detection).

**Use cases**

- `list_providers` — configured providers only.
- `start_desktop_sign_in` — stores `{state → code_challenge}` in Redis (5 min), then redirects to
  the provider's authorize URL with the backend's own `state`, `nonce` and PKCE.
- `complete_provider_callback` — exchanges the provider code, verifies the ID token (issuer,
  audience, nonce, JWKS signature), creates or links the user, and issues a **single-use code
  bound to the desktop's code_challenge** (60 s). Then redirects to
  `mindos://auth/callback?code=…&state=…`.
- `exchange_desktop_code` — checks `SHA256(code_verifier) == code_challenge`, burns the code, and
  creates the session → `{accessToken, refreshToken, expiresAt}`.
- `refresh_session` — rotates the refresh token. Revocation is checked here.
- `sign_out` — revokes the session.
- `get_current_user`.

Access tokens are HS256 JWTs, 15 min, carrying `sub`, `sid` and `name`. The `CurrentUser`
dependency checks them without a database hit.

### 7.5 Module: AI Settings

**Aggregate `AiConfiguration`** (one per user)

- `provider: AiProvider` (`GEMINI | ANTHROPIC`), `model: str`, and `keys: dict[AiProvider, ProviderKey]`.
- `choose(provider, model)` — sets both together, so they can never disagree.
- `store_key(provider, ciphertext)` — replaces that provider's key.
- `has_key(provider)` — the only key information the UI ever receives.
- `ProviderKey` holds an envelope ciphertext (data key wrapped by the master key, nonce, tag) and
  never the plaintext.

**Model binding** (`domain/model_binding.py`) — exactly one of:

- `GeminiBinding(model, api_key)`
- `AnthropicBinding(model, api_key)`
- `InferenceFallback(model, reason)`

Handlers use `match` with `assert_never` on these, so mypy reports any case that isn't handled.

**Default resolution** for a user who has never saved anything: `DEFAULT_CHAT_MODEL`. A
`vendor/model` id (`google/gemini-2.5-flash`) runs on LiveKit Inference; a plain Gemini id runs
on `GEMINI_API_KEY`. The default applies until someone saves.

**Use cases**

- `get_ai_settings` → `{provider, model, hasKey: {gemini, anthropic}}`.
- `list_available_models(provider, apiKey?)` — uses the supplied (unsaved) key or the stored one.
  Results are cached in Redis for 10 min, keyed by provider and a SHA-256 fingerprint of the key.
- `save_ai_settings(provider, model, apiKey?)` — validate → check the key against the provider
  (one model-list call) → check the model is in the catalog → encrypt → save in one transaction
  → publish `AiSettingsChanged` (audit log, no key). Nothing to invalidate: settings aren't cached,
  and catalog entries are keyed by key fingerprint.
- `resolve_model_binding(user_id)` — in-process only. The voice worker calls it through
  `contracts.ModelBindingResolver`.

### 7.6 Module: Voice

**Aggregate `VoiceSession`** — `PENDING → ACTIVE → ENDED`, with `mode` (`SIGNED_IN | GUEST`),
room name, locale, time zone, `turns: list[VoiceTurn]`, end reason. Its methods enforce legal
transitions: a turn can't be recorded on an ended session, and a session can't end twice.
`claim(user, device)` turns a guest session into the user's when they sign in mid-conversation;
the participant identity is per session (`desktop-<session id>`), so it doesn't change.

**Use cases**

- `get_voice_availability` — whether LiveKit is configured.
- `start_voice_session` — rate-limited per user. Provisions the session and issues a LiveKit
  token that dispatches the agent with metadata `{voiceSessionId, mode, userIdentity, userName,
  locale, timeZone}`. **Never a key.**
- `start_guest_session` — **the default way to talk**: no sign-in. Rate-limited by IP and device
  id (5 per 10 min). Capped at 30 minutes. `mode = GUEST`.
- `claim_voice_session` — after a mid-conversation sign-in. Needs the new bearer token *and* the
  device id that started the session. Ends the user's other open sessions (`replaced`).
- `mark_session_active`, `end_voice_session`.
- `record_voice_turn` — the worker, in-process.
- `sweep_stale_sessions` — a lifespan background task that ends sessions left `PENDING`/`ACTIVE`
  past their TTL.

**Worker entry point** (`bootstrap/worker.py`, `python -m mindos.bootstrap.worker start`)

- **Registers as `mindos`** (`VOICE_AGENT_NAME`), the name every join token dispatches. (While
  the old worker ran against the same LiveKit project, it used `mindos-desktop` so the two could
  never receive each other's conversations.)
- **Warm-up** (`setup_fnc`) loads the VAD model and heavy imports once per process; 2 warm
  processes; 30 s start-up allowance. Measured: without it, the first call after a cold start
  missed LiveKit's 10 s limit and the agent never joined.
- **One small container per conversation.** LiveKit 1.9 runs jobs on threads with separate event
  loops, and an async database pool must not be shared between loops.
- **The model comes from the database, never the token:** `GetSessionOwner(session)` →
  `ResolveModelBinding(owner)` → `match` → `google.LLM` / `anthropic.LLM` / `inference.LLM`.
  Guests (no owner) get the service default with a lower output cap.
- **Gemini tuning (measured on `gemini-3.1-flash-lite`):** thinking off (`thinking_level=minimal`
  for Gemini 3, `thinking_budget=0` before it): 2.4–3 s to first token instead of 2–5.5 s.
  Calls time out at 12 s: Gemini refuses deadlines under 10 s.
- **Fallback:** the chosen model is wrapped in LiveKit's `FallbackAdapter`. If it errors (for
  example Gemini's 503 "high demand") or hasn't started replying within 8 s, that reply comes from
  LiveKit Inference `openai/gpt-4.1-mini`, with no second try on the overloaded model. The next
  reply tries the chosen model again.
- **Reply time (measured 2026-12-18, eight spoken questions):** 0.4 s to know the user has
  finished (full turn detector on LiveKit Inference, local one as its backup; never more than
  1.6 s), 0.2 s to the model's first word, 0.15 s to the first sound.
- Per turn: `RecordVoiceTurn`. On close and on shutdown: `EndVoiceSession(from_worker=True)`.
- **One tool set, gated per call:** `open_ai_settings` and `sign_out` (confirmed) need sign-in;
  `open_sign_in(resume)`, `hide_robot`, `move_robot(place | direction | x, y)`,
  `do_activity(activity)` and `end_conversation` are open.
  For a guest the desktop's gate answers `sign_in_required` with the reason, and the agent asks
  the sign-in question. An `auth_changed` event from the desktop switches the conversation to
  signed-in and the agent acknowledges it without asking the user to repeat themselves.
- The speech pipeline (turn detection, adaptive barge-in, preemptive generation, BVC noise
  cancellation, fillers, the quiet ending after 30 s of silence) came from the former `MindOs.Voice` worker.

**Verified end to end** (step 6, against LiveKit Cloud and Gemini, locally and in Docker): guest
session without sign-in → agent joins and greets (5 s in Docker) → "Please open the AI settings"
→ `open_ai_settings` → "You need to sign in first to change AI settings. Shall I open the
sign-in window?" → "Yes" → `open_sign_in(resume=open_ai_settings)` → claim (bearer + device id)
→ `auth_changed` → "Welcome, Ada. I'm opening those settings for you now." → session ended by its
new owner. Text was sent on LiveKit's chat topic in place of speech.

**Adding a provider** means one `ModelBinding` case, one catalog subclass, and one branch in the
worker's `match`. The type checker flags every place that needs updating.

### 7.7 API contracts

All bodies are camelCase JSON. Errors are RFC 9457 ProblemDetails
(`{type, title, status, code, detail}`).

**Identity**

- `GET  /api/auth/providers` → `{providers: [{id, displayName}]}`
- `GET  /api/auth/desktop/{provider}/start?state=&codeChallenge=` → `302` to the provider
- `GET  /api/auth/callback/{provider}` → `302 mindos://auth/callback?code=&state=`
- `POST /api/auth/desktop/exchange {code, codeVerifier}` → `{accessToken, refreshToken, expiresAt, user}`
- `POST /api/auth/refresh {refreshToken}` → same shape | `401 identity.session_revoked`
- `POST /api/auth/signout` → `204`
- `GET  /api/auth/me` → `{id, email, displayName}`

**AI Settings** (bearer)

- `GET  /api/ai/settings` → `{provider, model, hasKey: {gemini, anthropic}}`
- `POST /api/ai/models {provider, apiKey?}` → `{models: [{id, displayName}]}` (10/min per user).
  It's a POST so an unsaved key never appears in a URL or an access log.
- `PUT  /api/ai/settings {provider, model, apiKey?}` → `204` (idempotent)

**Voice**

- `GET  /api/voice/availability` → `{available}`
- `POST /api/voice/sessions {locale, timeZone}` (bearer) → `{sessionId, roomUrl, token, expiresAt}`
- `POST /api/voice/guest-sessions {locale, timeZone}` + header `X-Device-Id` → same shape (no sign-in)
- `POST /api/voice/sessions/{id}/claim` (bearer + `X-Device-Id`) → `204` | `404` (not this device's guest session) | `409 voice.session_ended`
- Desktop ↔ agent RPC: `contracts/desktop-protocol.json` (methods `mindos.command` and
  `mindos.event`, the action catalogue, valid and invalid examples), tested by both sides.
- `POST /api/voice/sessions/{id}/active` → `204` (owner: bearer, or the guest's `X-Device-Id`)
- `POST /api/voice/sessions/{id}/end {reason}` → `204` (owner only; anyone else gets `404`)

**Operations**

- `GET /health` (liveness), `GET /health/ready` (PostgreSQL + Redis)

## 8. Key flows

### 8.1 Startup and first conversation (no sign-in)

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Main as Electron main
    participant Robot as Robot
    participant API as api
    participant LK as LiveKit
    participant VW as voice worker

    Main->>Main: restore position, read refresh token (DPAPI)
    Main->>Robot: show robot overlay (Idle)
    opt refresh token present
        Robot->>API: POST /auth/refresh (silently)
        API-->>Robot: tokens (signed in)
    end
    Note over Robot: The robot waits. The mic stays off until the user starts talking.
    User->>Robot: click (or Ctrl+Shift+M)
    alt signed in
        Robot->>API: POST /voice/sessions
    else not signed in
        Robot->>API: POST /voice/guest-sessions (X-Device-Id)
    end
    API-->>Robot: {sessionId, roomUrl, token}
    Robot->>LK: join, publish mic
    LK->>VW: job (mode = SIGNED_IN | GUEST)
    VW-->>User: "Hi! What can I do for you?"
```

The robot never starts the microphone by itself. It listens only after a click or when it's
called by name.
On the very first launch, a bubble says *"Hi, I'm MindOS. Click me to talk."*

### 8.2 Sign-in on demand: "open AI settings" as a guest

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant VW as voice worker
    participant Robot as Robot (access gate)
    participant Main as Electron main
    participant BR as System browser
    participant API as api

    User->>VW: "Open AI settings."
    VW->>Robot: RPC open_ai_settings
    Robot->>Robot: gate: action is signedIn, user is not → save pending intent
    Robot-->>VW: sign_in_required (reason: change AI settings)
    VW-->>User: "You need to sign in first to change AI settings. Shall I open the sign-in window?"
    alt user says yes
        User->>VW: "Yes."
        VW->>Robot: RPC open_sign_in(resume = open_ai_settings)
        Robot->>Main: dialog:open-sign-in {reason}
        Main->>BR: PKCE sign-in (§10), user picks Google or Microsoft
        BR->>Main: mindos://auth/callback?code&state
        Main->>API: POST /auth/desktop/exchange
        API-->>Main: tokens
        Main-->>Robot: auth:signed-in
        Robot->>API: POST /voice/sessions/{id}/claim (bearer + X-Device-Id)
        Robot->>VW: RPC auth_changed {signedIn, userName}
        Robot->>Robot: resume pending intent → dialog:open-model-config
        VW-->>User: "You're signed in. Opening AI settings now."
    else user says no, or cancels sign-in
        Robot->>Robot: clear pending intent
        VW-->>User: "No problem. Just ask whenever you want to change it."
    end
```

The same gate handles **Model settings** from the right-click menu. The question appears in the
speech bubble with Yes / Not now, and everything after the answer is identical.

### 8.3 Signed-in conversation and model resolution

```mermaid
sequenceDiagram
    autonumber
    participant Robot as Robot
    participant API as api
    participant LK as LiveKit
    participant VW as voice worker
    participant MED as Mediator (in worker)
    participant LLM as Gemini / Claude

    Robot->>API: POST /voice/sessions
    API-->>Robot: {roomUrl, token}
    Robot->>LK: join
    LK->>VW: job {voiceSessionId, mode=SIGNED_IN}
    VW->>MED: ResolveModelBinding(user)
    MED-->>VW: GeminiBinding | AnthropicBinding | InferenceFallback
    loop each turn
        VW->>LLM: stream reply
        VW->>MED: RecordVoiceTurn(firstAudioMs, interrupted)
    end
    VW->>MED: EndVoiceSession(reason)
```

### 8.4 Save model configuration

```mermaid
sequenceDiagram
    autonumber
    participant Cfg as Model config dialog
    participant API as api
    participant Prov as Gemini / Anthropic
    participant DB as PostgreSQL
    participant RC as Redis

    Cfg->>API: GET /ai/settings
    Cfg->>API: POST /ai/models {anthropic, apiKey}
    API->>RC: cache hit? (provider + key fingerprint)
    API->>Prov: GET models (on a cache miss)
    API-->>Cfg: model list
    Cfg->>API: PUT /ai/settings {provider, model, apiKey}
    API->>API: validate → check key → model in catalog → encrypt
    API->>DB: one transaction: ai_configurations + provider_keys
    API-->>Cfg: 204 → config:saved → robot confirms
```

## 9. Data model

```mermaid
erDiagram
    users ||--o{ external_accounts : "signs in with"
    users ||--o{ user_sessions : "has"
    users ||--o| ai_configurations : "configures"
    ai_configurations ||--o{ provider_keys : "stores"
    users ||--o{ voice_sessions : "talks in"
    voice_sessions ||--o{ voice_turns : "records"

    users {
        uuid id PK
        text email UK
        text display_name
        timestamptz created_at
        timestamptz updated_at
    }
    external_accounts {
        uuid id PK
        uuid user_id FK
        text provider
        text subject
    }
    user_sessions {
        uuid id PK
        uuid user_id FK
        bytea refresh_token_hash UK
        timestamptz expires_at
        timestamptz last_seen_at
        timestamptz revoked_at
        text revoked_reason
    }
    ai_configurations {
        uuid id PK
        uuid user_id FK,UK
        text provider
        text model
        timestamptz updated_at
    }
    provider_keys {
        uuid id PK
        uuid configuration_id FK
        text provider
        bytea ciphertext
        text key_id
        timestamptz updated_at
    }
    voice_sessions {
        uuid id PK
        uuid user_id FK "null for guests"
        text mode
        text status
        text room_name UK
        text locale
        text time_zone
        timestamptz started_at
        timestamptz ended_at
        text end_reason
    }
    voice_turns {
        uuid id PK
        uuid session_id FK
        int first_audio_ms
        bool interrupted
        timestamptz recorded_at
    }
```

- Constraints: unique `(provider, subject)` on `external_accounts`; unique
  `(configuration_id, provider)` on `provider_keys`; check constraints on every enum column.
- Indexes: `user_sessions(user_id) WHERE revoked_at IS NULL`;
  `voice_sessions(status, started_at)` for the sweeper.
- Text enums rather than native PostgreSQL enums, so adding a value doesn't need a type migration.
- Each module owns its tables. Foreign keys across modules exist only to `users.id`.

## 10. Security

**Secrets**

- API keys use **envelope encryption**: a random 256-bit data key per row encrypts the key with
  AES-256-GCM. The data key is wrapped by the master key (`SECRETS_MASTER_KEY`, from a secrets
  manager in production), and `key_id` names the master key. Rotation re-wraps data keys without
  touching the ciphertext.
- Plaintext exists only inside `resolve_model_binding`, `list_available_models` and
  `save_ai_settings`, and only in memory. No endpoint returns a key.
- A logging filter redacts `apiKey`, `refreshToken`, `code`, `codeVerifier` and `Authorization`.
  Request bodies are never logged.

**Authentication**

- Desktop sign-in follows RFC 8252: system browser, PKCE, custom-scheme redirect, single-use codes
  bound to the desktop's challenge.
- Access tokens 15 min, in memory only. Refresh tokens are rotated on every use, stored as SHA-256
  hashes on the server and DPAPI-encrypted on the desktop. Reusing one revokes the whole family.
- `state` is checked on every redirect; `nonce` on every ID token.

**Electron hardening**

- `contextIsolation`, `sandbox`, no `nodeIntegration`, no `webviewTag`.
- Strict CSP; navigation and `window.open` denied; `app://` protocol instead of `file://`.
- Electron fuses: `RunAsNode` off, ASAR integrity on.
- The installer is code-signed.

**Guest (anonymous) conversations**

- Talking needs no account, so guests are bounded by cost, not by features: 30-minute cap, the
  service-default model with an output-token cap, rate limits by IP and device id.
- A guest can't read or change any user data. Gated actions are refused on the desktop and by
  the API, whatever the conversation says (§6.8).
- Claiming a guest session needs the new bearer token *and* the original device id, so a
  session id alone can't be taken over.

**Transport**

- HTTPS only outside development. CORS allows only the desktop's `app://mindos` origin.

## 11. Reliability

- **API unreachable** → the robot shows Offline and retries with backoff (1 s → 30 s, jitter).
- **LiveKit unavailable** → `/api/voice` reports unavailable and the robot shows Error. The model
  configuration dialog still works.
- **Saved key revoked by the provider** → the binding resolves to `InferenceFallback`, and the
  robot says it is using the default model.
- **Model withdrawn by the provider** → the catalog no longer lists it, and the dialog asks the
  user to pick another.
- **Network drop mid-conversation** → LiveKit reconnects; the robot shows Connecting and resumes.
- **Stale sessions** → the sweeper ends them.
- **Second app instance** → the single-instance lock focuses the existing robot.

## 12. Performance budgets

- Desktop cold start to robot visible < 1.5 s.
- Robot renderer < 60 KB gzip, excluding `livekit-client`, which loads on first connect.
- Idle robot < 1 % CPU and < 150 MB across all Electron processes.
- First reply: under 2 s from click to the robot's first word.
- Sign-in hand-back: under 1 s from the deep link to the resumed action.
- Conversational turn (end of speech → first audio): p50 < 900 ms, p95 < 1.6 s.
- API: p95 < 50 ms for authenticated reads; `POST /api/ai/models` < 800 ms uncached, < 50 ms
  cached. All I/O is async; no blocking calls in request handlers (enforced by Ruff `ASYNC` rules).

## 13. Observability

- OpenTelemetry tracing: FastAPI, SQLAlchemy, httpx and Redis instrumentation, plus one span per
  mediator message (`usecase.<module>.<name>`).
- JSON logs with `request_id`, `user_id` and `usecase`, redacted as described in §10.
- Metrics:
  - `mindos_usecase_duration_seconds{usecase,outcome}` — from the logging behaviour, for every
    use case at once
  - `mindos_voice_guest_sessions_total{outcome}`
  - `mindos_access_sign_in_prompts_total{action, outcome=accepted|declined|completed|abandoned}`
  - `mindos_llm_binding_total{provider}`
  - `mindos_llm_fallback_total`
- The desktop app keeps rotating local logs (no tokens, no transcripts).

## 14. Coding standards

- **Docstrings everywhere public** (Google style), checked by Ruff's `D` rules. Every module
  starts with a docstring saying what it is for. Every class and public function documents its
  purpose, args, returns and the errors it can produce. Comments explain *why*, never *what*.
- **JSDoc** on every exported TypeScript symbol in `MindOs.Desktop`.
- **Strict typing**: mypy `--strict` and no `Any` in domain or application code. Generics
  (`Repository[T, TId]`, `Handler[TMessage, TResult]`, `Result[T]`) instead of casts.
- **No duplication**: before adding code, check the shared kernel. If a second module needs the
  same thing, it moves into `shared/` as a generic, never copy-pasted.
- **Expected failures return `Result.fail`**; exceptions are reserved for bugs and
  infrastructure faults.
- **One use case per folder**; file names say what they hold (`command.py`, `handler.py`,
  `route.py`, `validator.py`).
- **Naming**: snake_case modules, PascalCase classes, `*Command` / `*Query` / `*Handler`.

## 15. Testing strategy

- **Unit** (fast, no I/O) — aggregates and their invariants; every handler with `tests/fakes.py`
  (`InMemoryRepository`, `FakeClock`, `FakeCache`, fake catalogs and transport).
- **Integration** (Testcontainers PostgreSQL + Redis) — every route: auth, rate limits, error
  shapes, the migration on an empty database, envelope encryption round-trip, catalog caching by
  fingerprint. A test asserts that no response body ever contains a stored key.
- **Architecture** — import-linter contracts (§4.1) run as a test.
- **Voice** — binding selection matrix; gated tools return `sign_in_required` for guests;
  claim rules (wrong device, other user, retry, ended session); the voice protocol contract
  against `contracts/voice-protocol.examples.json`.
- **Access gate (desktop)** — for every catalogue action: runs when signed in; when not, saves the
  intent, asks, and resumes exactly once after sign-in; expires after 5 minutes; is cleared on
  decline or cancel.
- **Desktop** — Vitest for the state machine, position clamping, IPC validation and deep-link
  parsing; Playwright for Electron for launch → drag → relaunch keeps position → configuration
  save against a mocked API.
- Coverage gate: 85 % lines on `domain` and `application`.

## 16. Repository layout

**After the change**

```
MindOS/
  MindOs.Backend/        Python modular monolith (api + voice worker)
  MindOs.Desktop/        Electron robot app
  contracts/             voice-protocol examples shared by desktop and worker
  docker/postgres/       init script
  docs/                  architecture/14-desktop-robot.md, design/, README
  .github/workflows/     ci.yml, security.yml
  docker-compose.yml
  .env.example
  README.md
```

**Removed** (2026-12-01; unused legacy, still in git history):

- `apps/` (NestJS API, Next.js web, Python ai, worker), `packages/`
- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `.prettierrc`
- `infra/` (Kubernetes and Terraform for the legacy apps), `scripts/` (Kubernetes helpers),
  `deploy.py`, `build-and-deploy.ps1`
- The docs that describe them: `docs/01`–`09`, `docs/ARCHITECTURE.md`, `docs/local-k8s.md`,
  `docs/architecture/01`–`13`

**Removed** (2026-12-02, on request, still in git history):

- `MindOs.Service/` (.NET), `MindOs.UI/` (React), `MindOs.Voice/` (merged into the backend as
  `modules/voice/agent/`), `contracts/voice-protocol.examples.json`, and their Compose services
  and CI job. Compose now runs `postgres`, `redis`, `migrate`, `api` and `voice`.
- Not removed: the old `mindos_service` database in PostgreSQL (data is never deleted
  implicitly) and the old local Docker images.

## 17. Delivery plan

1. ✅ **Clean-up** — remove the unused legacy and update CI (§16).
2. ✅ **Backend foundation** — `MindOs.Backend` scaffold, shared kernel, bootstrap, health checks,
   Alembic baseline, CI job.
3. ✅ **Identity module** — desktop PKCE broker, tokens, refresh rotation, current user.
4. ✅ **AI Settings module** — configuration aggregate, envelope encryption, both catalogs, save,
   binding resolution.
5. ✅ **Voice module** — sessions, guest sessions (the default), claim after sign-in, LiveKit
   transport, sweeper.
6. ✅ **Worker merge** — `mindos/modules/voice/agent/`, in-process mediator, direct Gemini and
   Anthropic, fallback to LiveKit Inference, warm processes.
7. ✅ **Desktop** — robot overlay (no window), access gate, sign-in and model configuration
   dialogs, right-click menu, global shortcut, Windows installer (unsigned).
8. ✅ **Removal** — `MindOs.Service`, `MindOs.UI` and `MindOs.Voice` removed (§16), on request,
   before real provider sign-in could be verified (see below).
9. **Quality gate** — Ruff, mypy `--strict`, pytest (unit, integration, architecture), desktop
   typecheck/lint/test/package, and a manual check on a dual-monitor Windows machine.

Steps 1–7 are done (2026-12-01). Backend: 79 tests, mypy `--strict` and import-linter clean,
migration verified on PostgreSQL 16, image builds and runs (API + worker) under Compose.
Desktop: 60 tests, type-checked, lint-clean, built and packaged. The voice flow is verified end
to end (§7.6).

**Not yet verified:** a real Google (or Microsoft) sign-in through the desktop. The backend
brokers the provider's authorization-code flow, which needs the OAuth client *secret*; this
environment has `GOOGLE_CLIENT_ID` but no `GOOGLE_CLIENT_SECRET`. Until it's set (with
`<backend>/api/auth/callback/google` as an authorized redirect URI in Google Cloud), nobody can
sign in, so the gated actions (AI settings, sign out) can't be reached. Talking works without it.

## 18. Architecture decisions

**ADR-D1 — Electron over Tauri.** Reliable transparent, always-on-top windows, Chromium WebRTC and
mic permissions, and DPAPI-backed storage on Windows. Tauri gives a smaller binary but needs a Rust
toolchain and has WebView2 quirks; a native WPF/WinUI shell would need a rewritten LiveKit client.

**ADR-D2 — Lit web components with Atomic Design, not React and not hand-written DOM.**
Chosen: Lit 3 + signals + design tokens (§6.2). It gives a real, reusable component library for
about 8 KB in total, with scoped styles and standard custom elements that will work under any
future framework. Rejected: React (around 45 KB plus a virtual DOM for one robot and two small dialogs, and
the old HUD components aren't reused anyway); hand-written DOM (fine for one surface, but with no
component model there's nothing for Atomic Design to organise, and markup gets duplicated between
the two dialogs); Svelte (a compiler and its own conventions for little gain over Lit at this
size). Revisit if a dashboard view returns.

**ADR-D3 — System browser + PKCE for sign-in.** Google rejects embedded user agents, and an
embedded login page can phish. The backend brokers the provider flow; the desktop only ever holds
a single-use code.

**ADR-D4 — API keys stored server-side, envelope-encrypted, per user.** The voice worker runs
server-side and needs the key; storing it on the desktop would mean sending it every session.
Putting it in LiveKit metadata would expose it to the client.

**ADR-D5 — The worker is a second entry point of the monolith.** It uses the same mediator and use
cases in-process. Rejected: an internal HTTP API (an extra hop, a shared token, and a contract to
keep in sync) and the worker reading tables directly (bypasses aggregates and duplicates
decryption).

**ADR-D6 — Anyone can talk; no sign-in to start.** A conversation starts as an anonymous guest
session and stays fully conversational. Rejected: requiring sign-in first (a wall in front of
the whole product), and asking about sign-in at start-up (an interruption most users don't
need).

**ADR-D7 — Drop Missions.** No screen uses it and the robot doesn't need it. Removing it halves the
first backend's scope. It can return later as `modules/missions`.

**ADR-D8 — Python backend instead of .NET.** The product's hardest part is the voice agent, and
LiveKit Agents is Python-first. With the agent in Python, a Python API means one language, shared
domain code and no cross-service contract. The API is I/O-bound (models and speech dominate
latency), so .NET's raw throughput doesn't change user-perceived speed. Rejected: .NET 11 API +
Python worker (two languages and an internal contract for no user-visible gain) and a TypeScript
backend with the Node.js agents SDK (it lags the Python SDK in turn-taking features).
Accepted cost: weaker static guarantees, mitigated by mypy `--strict`, Pydantic validation at
every boundary and import-linter.

**ADR-D9 — Modular monolith with vertical slices.** One deployable keeps operations simple for a
small team. Modules with explicit contracts keep it splittable. Slices keep each use case in one
place. Rejected: microservices (network and operational cost with no scaling need) and a classic
layered app (each feature spread across controllers/, services/ and repositories/).

**ADR-D10 — A generic shared kernel instead of per-module plumbing.** Repository, mediator,
pipeline, result mapping, catalog and OIDC adapters are written once as generics. Rejected: a
third-party mediator or repository library (a dependency for about 150 lines of code we fully
control).

**ADR-D11 — The robot is a frameless overlay, not a window, and there is no tray icon.**
Chosen: the robot is drawn on a fully transparent, frameless, non-focusable surface sized to the
robot, hidden from the taskbar and Alt+Tab, with click-through outside the robot's pixels.
Everything else is reached from the robot's right-click menu and `Ctrl + Shift + M`. The desktop
shows the robot and nothing else. Rejected: a small framed window (looks like an app, not a
companion); a full-screen transparent overlay (would sit over every app and make click-through
fragile on multiple monitors); a tray icon (a second thing on screen, and redundant with the
right-click menu). Accepted cost: a user who hides the robot needs the shortcut to bring it back;
the first "Hide" shows a one-time bubble saying how.

**ADR-D12 — Just-in-time sign-in with intent resume, enforced in three layers.**
Chosen: actions are declared once with an access level. A gated action asked for by a guest is
stored as a pending intent, the robot asks to sign in, and the action resumes after sign-in in the
same conversation (the guest session is claimed, not replaced). Desktop and API enforce it; the
agent only makes it sound natural. Rejected: separate guest and signed-in tool sets (the agent
couldn't even explain what needs sign-in); asking the user to repeat the request after signing in
(feels broken); restarting the conversation on sign-in (loses context mid-sentence); trusting the
agent to enforce access (a prompt is not a security boundary).

## 19. Risks and open items

- **Provider sign-in configuration** — the desktop flow needs `GOOGLE_CLIENT_SECRET` (and/or
  Microsoft's) plus the backend callback URL registered with the provider. Until then nobody can
  sign in, and real sign-in hasn't been verified end to end.
- **`gemini-3.1-flash-lite` capacity** — during verification it often answered 503 "high
  demand" or took over 8 s. It's no longer the default, but users can still choose it; the
  fallback keeps those conversations going. Watch `mindos_llm_fallback_total`.
- **Code-signing certificate** — needed before distributing the installer outside the team.
- **App icon** — the installer currently uses Electron's default icon.
- **Provider model naming drift** — the dropdown always comes from the live catalog. The fallback
  model stays on Gemini through LiveKit Inference.
- **Guest-conversation cost** — talking without an account is now the default, so guest usage
  runs on the service's Gemini key. Bounded by the 30-minute cap, output-token cap and per-device
  rate limits. Watch `mindos_voice_guest_sessions_total` after launch, and add a daily per-device
  quota if needed.
- **Corporate proxies** blocking `mindos://` or WebRTC — documented troubleshooting; TURN over TLS
  covers most networks.
- **Worker merge** — the worker and the API share the database pool settings. Each entry point
  sizes its own pool; checked under load in step 8.
