# 15 · Desktop system tools: date/time and open-app

> **Status:** Proposed — not implemented
> **Scope:** MindOs.Backend (voice agent), MindOs.Desktop (renderer + main), `contracts/desktop-protocol.json`
> **Builds on:** [14 · Desktop Robot](14-desktop-robot.md) — the RPC bridge, the action catalogue and the access gate

## 1. Goal

Let the user ask the robot:

- *"What time is it?"* / *"What's the date today?"* → the robot answers with the **PC's local** date, time and time zone.
- *"Open Notepad"* / *"Open Calculator"* / *"Open Chrome"* → the robot launches that app on the PC, **only if the user has allowed it**.

## 2. Principles (unchanged from doc 14)

1. **The agent never touches the PC.** Every tool is one `mindos.command` RPC; the desktop carries it out with its own code.
2. **Everything goes through the access gate.** Voice, the right-click menu and the keyboard all use the same gate and the same action catalogue.
3. **The contract file is the source of truth.** `contracts/desktop-protocol.json` changes first; the Python and TypeScript mirrors and their contract tests follow.
4. **The model only chooses. The desktop decides.** The model can choose an app *name*, but the desktop decides what that name means and whether it may run. A path or a command line never crosses the wire.

## 3. Why the desktop answers the time, not the worker

The voice worker runs in Docker (or the cloud), usually on **UTC** and possibly on another machine. If it answered, the user would get the server's clock. The renderer already knows the PC's clock and zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`), so it answers with no IPC to main and no permission prompt.

## 4. Architecture

```mermaid
flowchart LR
  subgraph Cloud["Voice worker · MindOs.Backend"]
    LLM["LLM"]
    AST["MindOSAssistant<br/>get_local_time()<br/>open_app(app)"]
    BR["DesktopBridge<br/>perform_rpc"]
    LLM -- tool call --> AST --> BR
  end

  subgraph Desktop["MindOs.Desktop"]
    subgraph Renderer["Robot renderer (sandboxed)"]
      VC["voice-controller<br/>parseCommand (zod)"]
      GATE["AccessGate<br/>sign-in + permission"]
      TOOLS["desktop-tools.ts"]
      CLOCK["clock: Intl / Date"]
    end
    subgraph Main["Main process (Node)"]
      IPC["register-handlers<br/>system:open-app (zod)"]
      PERM["PermissionStore<br/>userData/permissions.json"]
      REG["AppRegistry<br/>allowlist → launch spec"]
      LAUNCH["Launcher<br/>spawn / shell.openExternal<br/>rate limit + audit log"]
    end
    SET["Settings dialog<br/>Desktop tab"]
  end

  OS[("Windows")]

  BR -- "LiveKit RPC<br/>mindos.command" --> VC --> GATE --> TOOLS
  TOOLS -- get_local_time --> CLOCK
  TOOLS -- "open_app · IPC invoke" --> IPC --> PERM
  IPC --> REG --> LAUNCH --> OS
  SET -- toggle + approved apps --> PERM
  GATE -. "reads permission state" .-> PERM
```

| Piece | Where | New / changed |
|---|---|---|
| `get_local_time`, `open_app` tools | `voice/agent/assistant.py` | New `@function_tool`s using the existing `_run` helper |
| Action catalogue + args | `contracts/desktop-protocol.json`, `protocol.py`, `desktop-protocol.ts` | 2 actions, `app` arg, `clock` result field, `permission_required` status |
| Access gate | `features/access/access-gate.ts` | New policy kind: `permission` (besides `open` / `signedIn`) |
| Desktop tools | `features/voice/desktop-tools.ts` | 2 new `case`s |
| IPC channel | `shared/ipc-channels.ts`, `ipc-contract.ts`, preload `api.ts` | `INVOKE.systemOpenApp`, `INVOKE.permissionsGet` |
| PermissionStore | `main/platform/permission-store.ts` | New, same pattern as `position-store.ts` |
| AppRegistry + Launcher | `main/system/app-registry.ts`, `main/system/launcher.ts` | New |
| Settings UI | `organisms/mos-desktop-permissions-form.ts`, new tab in settings | New |
| Persona | `voice/agent/persona.py` | Tell the model to use the tools and never guess the time |

## 5. Contract changes

`contracts/desktop-protocol.json` (then mirrored in both languages):

```jsonc
"actions": {
  // ...existing...
  "get_local_time": { "access": "open" },
  "open_app":       { "access": "permission", "permission": "open_apps",
                      "reason": "open apps on this PC" },
  "open_settings":  { "access": "open" }   // args.tab: "ai" | "voice" | "desktop"
}
```

- **`ActionArgs`** gets `app: string` (max 64 characters). This is the **spoken name** ("notepad", "vs code"), never a path.
- **`CommandResult`** gets the optional `clock: { iso, timeZone, utcOffset, weekday }`. Older workers ignore extra fields (`extra="ignore"`), so this change is backward compatible.
- **`status`** gets the new value `"permission_required"`.
- New `invalid.commands` entries lock down the dangerous shapes:
  `{"name":"open_app","args":{"app":"C:\\Windows\\System32\\cmd.exe"}}` is accepted by the schema but **refused by the registry**. The test belongs in the main-process unit tests, not in the schema. `{"name":"open_app","args":{"path":"..."}}` is refused by the schema (unknown field).

## 6. Flow A — "What time is it?"

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant A as Agent (worker)
  participant R as Robot renderer
  participant G as AccessGate
  U->>A: "What time is it?"
  A->>R: RPC mindos.command {action: get_local_time}
  R->>G: request(command)
  G->>G: policy = open → allow
  G->>R: perform → Intl / Date
  R-->>A: {ok, message:"Wed 2 Dec 2026, 14:32", clock:{iso, timeZone:"Asia/Colombo", utcOffset:"+05:30"}}
  A->>U: "It's 2:32 in the afternoon, Wednesday the 2nd."
```

- Needs no sign-in and no permission. It only reads data and never leaves the PC except as the answer.
- The agent should **not** cache the answer across turns. It calls the tool again each time, so the answer never goes stale.

## 7. Flow B — "Open Notepad"

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant A as Agent (worker)
  participant R as Robot renderer
  participant G as AccessGate
  participant M as Main process
  participant P as PermissionStore
  participant X as AppRegistry + Launcher
  U->>A: "Open Notepad"
  A->>R: RPC {action: open_app, args:{app:"notepad"}}
  R->>G: request(command)
  G->>P: openApps enabled?
  alt permission off
    G-->>A: {ok:false, status:"permission_required", reason:"open apps on this PC"}
    A->>U: "I'm not allowed to open apps yet. Want me to open settings so you can turn it on?"
  else permission on
    G->>M: invoke system:open-app {app:"notepad"}
    M->>M: zod-validate payload
    M->>X: resolve("notepad")
    alt not in approved list
      X-->>A: {ok:false, message:"Notepad isn't on your allowed list. Allowed: Calculator, Chrome."}
    else approved
      X->>X: rate-limit check, audit log line
      X->>X: spawn(exe, [], {shell:false, detached:true})
      X-->>A: {ok:true, message:"Opened Notepad."}
      A->>U: "Done, Notepad is open."
    end
  end
```

## 8. Permission model

There are two independent checks, both on the desktop.

| Check | Where it lives | Why |
|---|---|---|
| **Master switch:** "Let MindOS open apps" | `PermissionStore`, **local to this PC**, default **off** | It's about *this* machine, not the account. Signing in on another PC must not grant it there. |
| **Approved apps list** | `PermissionStore` | The user ticks which apps the robot may open. Anything else is refused, even if the switch is on. |

- **Sign-in is not required.** A guest at the PC is still the person at the keyboard. The local switch is the real control. (If you want it account-gated as well, set `access: "signedIn"` and add the permission check; the gate supports both.)
- **The gate reads permission state from main** through `INVOKE.permissionsGet` and caches it until main pushes `PUSH.permissionsChanged`. **Main re-checks on every launch** anyway, so a compromised renderer still can't skip it.
- **Turning permission on** happens only in the Settings window (*Desktop* tab), by the user's own click. The agent can *open* that window (like `open_ai_settings`) but can never flip the switch. No action exists for it.

### Settings → Desktop tab (sketch)

```
┌ Settings ─────────────────────────────────────────┐
│  AI   Voice   [Desktop]                           │
│                                                   │
│  Let MindOS open apps on this PC        [  ●○ ]   │
│                                                   │
│  Apps MindOS may open                             │
│   ☑ Calculator        ☑ Notepad                   │
│   ☑ File Explorer     ☐ Google Chrome             │
│   ☐ Visual Studio Code                            │
│   + Add from Start menu…                          │
│                                                   │
│  Recent: Notepad · 14:32 · by voice               │
└───────────────────────────────────────────────────┘
```

## 9. App registry (main process)

The model passes a name. The registry maps it to a launch spec it built itself.

```ts
interface AppEntry {
  id: string;              // "notepad"
  label: string;           // "Notepad"  (what the robot says)
  aliases: string[];       // ["note pad", "text editor"]
  launch:
    | { kind: 'exe'; file: string }          // absolute path resolved by the registry
    | { kind: 'uri'; uri: string }           // "ms-settings:", "calculator:"
    | { kind: 'aumid'; id: string };         // Store apps via explorer shell:AppsFolder\<AUMID>
}
```

- **Built-in entries:** Calculator (`calculator:`), Notepad (`%SystemRoot%\System32\notepad.exe`), File Explorer, Settings (`ms-settings:`), Paint.
- **"Add from Start menu…"** reads the `.lnk` shortcuts in `%ProgramData%` and `%AppData%\Microsoft\Windows\Start Menu\Programs` with `shell.readShortcutLink`. The user picks from the list, and only the picked entries are stored.
- **Matching:** names are normalised (lower case, punctuation removed), then matched exactly against the id or an alias, then fuzzily (an edit distance of 2 or less) against the approved entries only. If more than one entry matches, the result asks the agent which one the user meant.
- **Launching:**
  - `child_process.spawn(file, [], { shell: false, detached: true, stdio: 'ignore' }).unref()` for exe entries
  - `shell.openExternal` for `uri` entries, but only for URI schemes on a fixed list
  - Never `exec` and never `shell: true`. The model's text is never used as an argument.
- **Guards:**
  - At most 5 launches per minute.
  - Each launch adds one JSON line to `userData/logs/launches.log`: time, app id, source (voice, menu or keyboard).

## 10. Agent side

```python
@function_tool
async def get_local_time(self, context: RunContext[None]) -> str:
    """Get the current date, time and time zone on the user's PC. Always call this
    instead of guessing; call again for every new question about time or date."""
    return await self._run(context, "get_local_time", action("get_local_time"))

@function_tool
async def open_app(
    self,
    context: RunContext[None],
    app: Annotated[str, Field(max_length=64, description="The app's name as the user said it, e.g. 'notepad'.")],
) -> str:
    """Open an app on the user's PC. Only apps the user approved in Settings can open."""
    return await self._run(context, "open_app", action("open_app", app=app))
```

- `tool_answer()` gets a `permission_required` branch, like the existing `sign_in_required` branch. It tells the model to explain this and to offer `open_settings(tab="desktop")`.
- `persona.py` gets one line telling the model to use these tools for time or date questions and for "open X" requests, and never to claim it opened something unless the result said `OK`.

## 11. Security review

| Threat | Mitigation |
|---|---|
| Prompt injection makes the model run arbitrary programs | There's no path or argument on the wire. The registry only resolves approved ids, and the switch is off by default. |
| A compromised or buggy renderer calls IPC directly | Main validates the payload with zod and re-checks the permission and the allowlist on every call. |
| Shell injection through the app name | `shell:false`, and the spawn arguments are fixed. The name is only ever used as a lookup key. |
| Launch spam | Rate limit in main, and every launch is logged. |
| The agent flips its own permission | No action exists for it. Only the Settings window's own IPC writes `PermissionStore`. |
| A wrong clock from the server | The time is always read on the desktop. |

## 12. Testing

- **Contract:** add `get_local_time`, `open_app` and the new result and status shapes to `desktop-protocol.json`. The Python `test_voice_agent.py` and the TypeScript `desktop-protocol.contract.test.ts` pick them up automatically.
- **Desktop unit tests (vitest):**
  - `AccessGate` with the `permission` policy: off → `permission_required`; on → perform.
  - `AppRegistry`: alias and fuzzy matching, ambiguous matches, refusal of paths, `cmd.exe`, unknown names.
  - `Launcher`: the rate limit, and that `spawn` is called with `shell:false` (spawn mocked).
- **Backend unit tests:** `tool_answer` for `permission_required`, and the `clock` result being phrased correctly.
- **Manual:**
  - Ask "what time is it" with the Docker worker on UTC and check the answer is local time.
  - With the switch off, ask to open Notepad: the robot should offer Settings.
  - Turn the switch on and approve Notepad: Notepad should open.
  - Ask to open an app that isn't approved: the robot should list the allowed apps.

## 13. Delivery plan

| Step | Work | Size |
|---|---|---|
| 1 | Contract: `get_local_time` + `clock` result; mirrors and tests | S |
| 2 | `get_local_time` end to end (tool, desktop case, persona line) | S |
| 3 | Contract: `open_app`, `permission` policy, `permission_required` status | S |
| 4 | Main: `PermissionStore`, IPC channels, preload API | M |
| 5 | Main: `AppRegistry` (built-ins) + `Launcher` + audit log | M |
| 6 | Gate + desktop tool case + agent tool + `tool_answer` branch | S |
| 7 | Settings *Desktop* tab (switch, approved list, recent launches) | M |
| 8 | "Add from Start menu…" shortcut import | M |

Steps 1–2 can ship on their own, since they need no permission UI. Steps 3–7 are one release. Step 8 can follow later.

## 14. Later

The same pattern fits other actions: volume up and down, opening a URL in the default browser, battery status, timers and reminders. Each one is a catalogue entry, a gate policy and one desktop handler.
