# 06 — Realtime

SignalR, replacing the previous Socket.IO gateways. The event names are unchanged,
so the browser contract survived the move.

---

## Hubs

| Hub | Route | Status |
|---|---|---|
| `MissionHub` | `/hubs/mission` | Built |
| Chat | `/hubs/chat` | Not ported |
| Agent | `/hubs/agent` | Not ported |
| Voice | `/hubs/voice` | Not ported |
| Graph | `/hubs/graph` | Not ported |

The previous system had five Socket.IO namespaces: `/mission`, `/chat`, `/agent`,
`/voice`, `/graph`. The mapping is one hub per namespace.

---

## Authentication on a socket

A WebSocket handshake cannot carry an `Authorization` header, so the token is passed
as a query parameter — but only on hub paths:

```csharp
OnMessageReceived = context =>
{
    var token = context.Request.Query["access_token"];

    if (!string.IsNullOrEmpty(token)
        && context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
    {
        context.Token = token;
    }

    return Task.CompletedTask;
}
```

The path check is the point. Accepting a query-string token anywhere would put
access tokens in every proxy log, access log and referrer for the whole API.

The client re-reads the token on each connection attempt rather than capturing it
once, so a reconnect after a refresh uses the new token rather than the expired one.

### `IHttpContextAccessor` does not work in a hub

A hub method arrives over an open socket, not on a request, so
`IHttpContextAccessor.HttpContext` is not reliably available. Hubs read
`Context.User` through `MindOsPrincipalExtensions` instead — the same claim parsing
the HTTP accessor uses, so neither path parses claims its own way.

---

## Grouping

Clients are grouped **per mission**, not per user:

```csharp
public static string GroupFor(Guid missionId) => $"mission:{missionId:N}";
```

A delta belongs to a mission. Grouping by user would push one mission's gauges to a
client watching another.

Joining is ownership-checked every time, including in `Watch` — a client can call it
at any time with any id, and the group it would otherwise join is the one receiving
that mission's deltas. A mission that is not the caller's is simply not joined;
reporting why would confirm the id exists.

---

## The event contract

Names are carried over verbatim from the previous `WS_EVENTS` constant, including
their inconsistent separators — mission, chat and graph use `:` while turn and voice
use `.`:

```
mission:snapshot    connection.ready      chat:token
mission:patch       transcript.partial    chat:done
mission:event       tool.started          agent:ask
mission:metric      response.stream       agent:token
mission:phase       session.handoff       graph:node_added
mission:objective
mission:signal      ← new
```

**The inconsistency was kept deliberately.** Normalising it would be a breaking
change to the client for no functional gain. They live in one place,
`RealtimeEvents`, and the implementation sends only from there.

`mission:signal` is the one addition. The previous contract carried signals only in
the snapshot, so a signal that changed mid-mission never reached a connected HUD
until it reconnected. Adding an event extends the contract without breaking it — a
client that does not subscribe behaves exactly as before.

---

## Snapshot then deltas

```
connect      →  mission:snapshot     the whole mission
thereafter   →  one delta per change
```

The snapshot is also the **recovery path**. After a dropped connection the client
takes the server's view wholesale rather than trying to replay what it missed, which
is why `OnConnectedAsync` and `Watch` both send one.

### Deltas are shaped by what actually changes

`mission:phase` sends the **entire pipeline**, not the one phase that moved:

```csharp
Task PhaseAdvancedAsync(Guid missionId, IReadOnlyList<MissionPhaseDto> phases,
                        int activePhaseIndex, CancellationToken ct = default);
```

Advancing closes one phase and opens the next, and the active index shifts. Sending
those halves separately would let the HUD paint a frame with no active phase at all.

`mission:objective` carries its `phaseId`, because the HUD groups objectives by
phase and a bare objective would have to be searched for to be placed.

`mission:metric` carries the whole trailing window, not just the new reading, so the
client never appends to its own sparkline and cannot drift from the server's view.

---

## Push after commit

The notifier fires after `SaveChangesAsync`, never before. An event published early
describes a change that may still be rolled back — which is how a client ends up
rendering state the database never held.

The request's cancellation token is deliberately **not** forwarded to the push. It
belongs to the HTTP request that caused the change, and that request completes as
soon as it has committed; passing it would cancel the push for clients still
connected and still waiting.

---

## The port

Handlers depend on `IMissionNotifier`, not on SignalR. The application layer never
references the framework, and the adapter lives in `Api` beside the hub.

The payoff is testability: the integration tests substitute a recording notifier and
assert which frames were pushed. Whether the right delta reached the hub is part of
what a handler does — a mission that advances in the database but pushes nothing
leaves every connected HUD stale, and a silent no-op double is exactly what would
let that pass.

---

## On the client

`useMissionStream` subscribes and folds each delta into the TanStack Query cache
with pure reducers from `features/mission/lib/apply-delta.ts`.

Every reducer returns the snapshot **unchanged** when the delta does not apply — a
different mission, an unknown phase, a re-delivered frame — so an unrelated frame
cannot force a re-render, and a duplicated log line cannot appear twice.

Reconnection is `withAutomaticReconnect()`, and on reconnect the client re-invokes
`Watch` because group membership does not survive a new connection.
