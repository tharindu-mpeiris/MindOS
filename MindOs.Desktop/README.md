# MindOs.Desktop

The MindOS desktop robot: an Electron app whose only visible part is the robot, standing on the
desktop over every other window. Say "Hi MindOS" or click it to talk; drag it anywhere; right-click for its menu.
Sign-in and AI settings open as dialogs only when needed. The design is in
[docs/architecture/14-desktop-robot.md](../docs/architecture/14-desktop-robot.md) §6.

## Layout

```
src/
  shared/      contracts used by every process: desktop-protocol.ts (voice agent RPC),
               ipc-contract.ts (+ ipc-channels.ts, dependency-free, for the preload)
  main/        Electron main process: windows/ (robot overlay, dialogs, window factory,
               app:// protocol), auth/ (PKCE, DPAPI token store, session), api/ (backend
               proxy: tokens never reach a renderer), ipc/, menu/, platform/ (geometry,
               position, device id)
  preload/     the typed, frozen window.mindos bridge
  renderer/
    app/            one entry per surface (robot, sign-in, model-config)
    design-system/  Atomic Design with Lit: tokens → foundations → atoms → molecules →
                    organisms → templates. Presentational only: properties in, events out.
    features/       headless state and logic: robot (state machine, drag), voice (LiveKit
                    session, controller, desktop tools), access (gate, pending intent),
                    auth, model-config
    pages/          containers that connect features to the design system
    core/           API client, strings, announcements
tests/unit/    Vitest: contract, state machine, access gate, geometry, drag, IPC allowlist,
               key validation, and the renderer's layer rules
```

## Run

The backend (MindOs.Backend) must be running; by default the app talks to `http://localhost:8000`.

```powershell
npm ci
```

```powershell
npm run dev
```

Point it at another backend with `MINDOS_API_URL`, for example `$env:MINDOS_API_URL = "http://localhost:8010"`.

## Quality gate

```powershell
npm run typecheck; npm run lint; npm test; npm run build
```

## Installer

```powershell
npm run package
```

Builds `release/MindOS Setup <version>.exe` (NSIS, per-user, registers `mindos://`). It's unsigned
until a code-signing certificate is configured in CI (architecture §19), so Windows SmartScreen
will warn on install.
