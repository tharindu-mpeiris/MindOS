<div align="center">

# MindOS

**A small robot that lives on your desktop and talks with you like a person.**

![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688?logo=fastapi&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![Lit](https://img.shields.io/badge/Lit-3-324FFF?logo=lit&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![LiveKit](https://img.shields.io/badge/LiveKit-Agents%201.9-FF6352)

</div>

---

## Overview

MindOS is a desktop companion. Nothing is on screen but the robot: no window, no taskbar button,
no tray icon. It stands on top of whatever you're doing, bottom-right at first and then wherever
you drag it.

- **Click it and talk.** No account needed: a conversation starts straight away, with natural
  turn-taking, interruptions and a voice that answers in about a second or two.
- **Sign in only when it matters.** Ask for something that changes your settings, such as "open
  the AI settings", and the robot checks whether you're signed in. If not, it says so, offers to
  open the sign-in window, and carries on with what you asked once you've signed in, in the same
  conversation.
- **Choose your AI.** The AI settings dialog switches between Google Gemini and Anthropic Claude,
  loads the models your key can use, and saves your key encrypted. The default is
  `gemini-3.1-flash-lite` on the service's own key.

The full design is in [docs/architecture/14-desktop-robot.md](docs/architecture/14-desktop-robot.md).

## Architecture

```mermaid
flowchart LR
    U((You))
    subgraph PC["Your Windows PC"]
        R["Robot<br/>(frameless overlay)"]
        D["Sign-in / AI settings<br/>dialogs (on demand)"]
        M["Electron main<br/>tokens · IPC · DPAPI"]
        B["System browser<br/>(sign-in only)"]
    end
    subgraph Backend["MindOs.Backend (Docker Compose)"]
        A["api<br/>FastAPI"]
        V["voice<br/>LiveKit Agents worker"]
        P[("PostgreSQL")]
        RD[("Redis")]
    end
    LK["LiveKit<br/>audio + RPC"]
    LLM["Gemini / Claude"]

    U -- voice --> R
    R & D <--> M
    M -- HTTPS --> A
    M --> B
    R <-- WebRTC --> LK
    LK <--> V
    V --> LLM
    A & V --> P & RD
```

- **MindOs.Backend**: one Python package, a modular monolith built with Clean Architecture, DDD
  and vertical slices. Three modules (Identity, AI Settings, Voice) on a generic shared kernel.
  The API and the voice worker are two entry points of the same code; the worker runs use cases
  in-process, with no internal HTTP between them.
- **MindOs.Desktop**: Electron with a Lit component library organised by Atomic Design, headless
  feature folders, and pages that connect the two. Tokens never leave the main process.
- **contracts/desktop-protocol.json**: the agent ↔ desktop RPC contract and the action catalogue
  (which actions need sign-in), tested by both sides.

## Repository structure

```
MindOS/
├── MindOs.Backend/          Python backend: API + voice worker (see its README)
│   ├── src/mindos/bootstrap/    composition root: settings, container, API, worker, migrate
│   ├── src/mindos/shared/       generic kernel: Result, Mediator, pipeline, repository, ports
│   ├── src/mindos/modules/      identity/ · ai_settings/ · voice/ (incl. agent/)
│   └── tests/                   unit · integration · architecture
├── MindOs.Desktop/          Electron robot app (see its README)
│   ├── src/main/                windows, auth, API proxy, IPC, menu, geometry
│   ├── src/renderer/            design-system/ (Atomic Design) · features/ · pages/ · core/
│   └── tests/unit/              contract, state machine, access gate, layer rules, ...
├── contracts/               desktop-protocol.json
├── docker/ · docker-compose.yml
└── docs/                    architecture/14-desktop-robot.md, design/
```

## Getting started

**Prerequisites:** Docker Desktop, Node.js 22+, and [uv](https://docs.astral.sh/uv/) for backend
development.

1. Copy `.env.example` to `.env` and fill in at least `AUTH_SIGNING_KEY`, `SECRETS_MASTER_KEY`,
   `GEMINI_API_KEY` and the three `LIVEKIT_*` values. For sign-in, add `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and register `http://localhost:8000/api/auth/callback/google` as an
   authorized redirect URI in Google Cloud.
2. Start the backend:

   ```powershell
   docker compose up -d --build
   ```

   This runs PostgreSQL, Redis, the migrations, the API on http://localhost:8000 (docs at `/docs`)
   and the voice worker.
3. Start the robot:

   ```powershell
   cd MindOs.Desktop; npm ci; npm run dev
   ```

   Or build the installer with `npm run package` and install `release/MindOS Setup <version>.exe`.

Say "Hi MindOS" or click the robot to talk. Right-click it for its menu; `Ctrl+Shift+M` shows or hides it.

## Configuration

Everything is in the repo-root `.env`; `.env.example` documents every setting. The backend reads
it both under Docker Compose and when run from a terminal. The desktop app only needs
`MINDOS_API_URL` when the backend isn't on `http://localhost:8000`.

## Quality gate

```powershell
cd MindOs.Backend; uv run ruff check .; uv run ruff format --check .; uv run mypy; uv run lint-imports; uv run pytest -q
```

```powershell
cd MindOs.Desktop; npm run typecheck; npm run lint; npm test; npm run build
```

CI runs both, plus the migrations against a real PostgreSQL and the robot's bundle budget.

## Security

- Talking needs no account; anything that changes a user's settings needs sign-in, enforced by
  the desktop's access gate, the Electron main process and the API.
- Sign-in uses the system browser with PKCE (RFC 8252); the desktop only ever receives a
  single-use code. Refresh tokens rotate and are revoked on reuse.
- Provider API keys are envelope-encrypted (AES-256-GCM) at rest and never returned to a client.
- Renderers are sandboxed with a strict CSP; tokens stay in the main process.

## Project status

- Backend (identity, AI settings, voice sessions, merged voice worker): ✅ built, verified end to
  end over LiveKit, locally and in Docker.
- Desktop robot app: ✅ built and packaged (unsigned installer, default icon).
- Real provider sign-in: needs `GOOGLE_CLIENT_SECRET` (or Microsoft's) to be configured.
- Planned: Playwright end-to-end tests, Storybook, code signing, an app icon.

## Documentation

- [Architecture: Desktop Robot](docs/architecture/14-desktop-robot.md): the whole system, flows,
  data model, security and decision records.
- [Robot design](docs/design/): the approved robot and its voice states.
- [MindOs.Backend](MindOs.Backend/README.md) and [MindOs.Desktop](MindOs.Desktop/README.md).

## Contributing

1. A new use case is a new folder under its module's `application/features/`, plus one
   registration line. A new UI piece goes at the right Atomic Design level.
2. Keep the quality gate green. Don't suppress lint or type rules.
3. Comments explain **why**. Public Python code has docstrings; exported TypeScript has JSDoc.
4. Change `contracts/desktop-protocol.json` first, then both sides, then run both contract tests.
