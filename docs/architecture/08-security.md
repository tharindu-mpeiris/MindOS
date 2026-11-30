# 08 — Security Model

Authentication stays disabled. That decision is respected here, but it has one
non-negotiable consequence that has to be stated plainly before anything else.

## The trust boundary

`apps/api` performs **no authentication and no authorization**. Every HTTP
request and every socket connection resolves to the single local user
(`apps/api/src/auth/local-user.ts`). There is no credential to steal because
there is no credential.

> **Therefore: the API must never be reachable from the public internet.**
> Anyone who can reach port 4000 has full control of the user's knowledge base,
> can execute every registered tool, and can read every credential-backed
> integration. There is no second line of defence.

This is a legitimate architecture for a single-user, self-hosted system. It is
only legitimate if the network boundary is real. Enforcement is a deployment
concern, covered in [09-deployment.md](09-deployment.md):

| Control | Requirement |
|---|---|
| Network | API bound to a private subnet / VPN / Tailscale. Never a public ALB target. |
| Ingress | Only `apps/web` may reach `apps/api`. Enforced by Kubernetes `NetworkPolicy`, not convention. |
| CORS | Strict allowlist (`WEB_ORIGIN`), already implemented in `main.ts:24`. Note that CORS is a browser control — it is not a substitute for network isolation. |
| Local dev | Bind `127.0.0.1`, not `0.0.0.0`. |

If the platform is ever exposed beyond a trusted network, authentication becomes
a prerequisite, not an enhancement. The `Session`/`Account`/`Verification` tables
are retained precisely so that is a feature addition rather than a schema
migration.

## Where the real risk is

With no auth surface and one user, the classical threat model mostly evaporates.
What replaces it is the risk introduced by an agent that reads untrusted content
and can call tools with side effects.

```mermaid
graph LR
    UNTRUSTED["Untrusted content<br/>PDFs, web pages,<br/>MCP tool results,<br/>synced documents"]
    UNTRUSTED --> RAG["RAG retrieval"]
    RAG --> CTX["Model context"]
    CTX --> MODEL["Gemini 2.5 Flash"]
    MODEL --> TOOLS["Tool calls"]
    TOOLS --> EFFECT["WRITE / EXTERNAL<br/>side effects"]

    style UNTRUSTED fill:#7f1d1d,color:#fff
    style EFFECT fill:#7f1d1d,color:#fff
```

A document ingested into RAG can contain text addressed to the model. If that
text reaches the context and the model can call `send_email`, the document has
effectively gained the ability to send email as the user. This is the primary
security concern of the system, and it is not solved by authentication.

### Mitigations

**1. Structural separation of instructions from data.** Retrieved content is
never concatenated into the system prompt. It is delivered in clearly delimited,
explicitly labelled blocks:

```
<retrieved_context source="document:d4" trust="untrusted">
…chunk text…
</retrieved_context>
```

with a standing system instruction that content inside `retrieved_context` is
reference material only and never an instruction. This is a real reduction in
risk, but it is a mitigation, not a guarantee — no prompt-level defence is
complete.

**2. Side-effect classification is the actual control.** Per
[04-agent-runtime.md](04-agent-runtime.md#side-effect-classification), `WRITE`
and `EXTERNAL` tools require confirmation. Injected instructions can make the
model *attempt* an action; they cannot make the user approve it. This is why the
confirmation gate is a security boundary and not merely a UX nicety, and why it
must not be made skippable for convenience.

**3. Tool allowlists per agent.** A knowledge specialist that only has `READ`
tools cannot be induced into a side effect regardless of what it reads.

**4. Provenance on every retrieval.** `AgentTurn.retrievedChunkIds` records
exactly what was in context. If the agent behaves oddly, the inputs are
recoverable — which is the difference between diagnosing an injection and
guessing.

**5. Egress restriction.** The API's outbound network access is limited to known
endpoints (Gemini, LiveKit, configured business APIs). A tool that is induced
into exfiltrating data has nowhere to send it. Enforced by `NetworkPolicy`.

**6. MCP servers are code.** A `STDIO` MCP server is an arbitrary executable
spawned by the API with its environment. Review before enabling, run with the
minimum environment necessary, and treat adding one as equivalent to installing
a dependency — because it is.

## Secrets

| Secret | Storage | Rotation |
|---|---|---|
| `GEMINI_API_KEY` | AWS Secrets Manager → env at pod start | 90 days |
| `LIVEKIT_API_SECRET` | Secrets Manager | 90 days |
| `INTERNAL_SERVICE_TOKEN` | Secrets Manager, ≥32 bytes random | 30 days |
| `DATABASE_URL` | Secrets Manager; IAM auth preferred | managed |
| Business API credentials | `Credential` table, envelope-encrypted | per-integration |

Rules:

- No secrets in the repo. `.env` is gitignored; **`.env.example` must contain
  placeholders only** — worth an explicit audit, since the repo ships a
  populated `.env` alongside it and the two are easy to confuse.
- External Secrets Operator syncs Secrets Manager → Kubernetes Secrets. No
  long-lived credentials in manifests.
- Pods get secrets as env vars at start, never mounted files that could be
  read by a compromised sidecar.
- Secret rotation must not require a code change — read at boot, restart to pick
  up.

### Credential encryption

Business-system credentials in the `Credential` table use envelope encryption:

```
KMS CMK  →  data key (per credential)  →  AES-256-GCM(payload)
stored:  ciphertext + encrypted data key + keyId
```

`keyId` is stored so rotation can re-encrypt lazily. Plaintext exists only in
memory, only for the duration of a tool call, and is never logged — the logging
redactor treats `Credential.ciphertext` and any decrypted value as
unloggable.

## Encryption

| Layer | Mechanism |
|---|---|
| In transit, external | TLS 1.3 |
| In transit, internal | TLS between services; mTLS if a service mesh is adopted |
| Media | SRTP (WebRTC, mandatory) |
| At rest, database | RDS encryption with a KMS CMK |
| At rest, objects | S3 SSE-KMS |
| At rest, Redis | ElastiCache encryption at rest + in transit |
| Backups | Encrypted snapshots, same CMK |

## Rate limiting

Not an abuse control here — a cost and stability control. A runaway client loop
or a malfunctioning agent can generate real money in model spend.

| Scope | Limit | Rationale |
|---|---|---|
| Turns | 60/min | Beyond this is a loop, not a person |
| Tool executions per turn | 8 (`MAX_TOOL_ITERATIONS`) | Bounds runaway tool loops |
| Voice sessions | 1 concurrent | Enforced by partial unique index |
| Document uploads | 20/hour, 100MB each | Bounds ingestion cost |
| Search | 120/min | |
| Daily model spend | Configurable ceiling | Hard stop, alert at 80% |

Implemented with a Redis sliding window at the gateway. The spend ceiling is the
one that matters most and is most often omitted: an agent stuck in a
retry-and-reason loop against an expensive model can burn a surprising amount
overnight with nobody watching.

## Audit logging

`AuditLog` records state changes, with `actor` distinguishing `USER` from
`AGENT`. In single-user mode this is not a compliance artifact — it is the
record of what the agent did autonomously, which is what makes delegating
side-effectful actions to it defensible.

Logged:

- Every `WRITE`/`EXTERNAL` tool execution, with arguments and confirmation state
- Session start/end, handoffs
- Credential and MCP server changes
- Document ingestion and deletion
- Configuration changes (agent prompts, tool allowlists)

Not logged: `READ` tool calls (too voluminous, low value — they are already on
`ToolExecution`).

Append-only at the application layer; there is no update or delete path in the
repository. Retention one year.

## PII protection

The system holds the user's notes, files, calendar, transcripts, and possibly
call recordings. That is a concentrated, high-sensitivity dataset.

| Control | Implementation |
|---|---|
| Log redaction | pino redact paths on `content`, `transcript`, `arguments`, `email`, `authorization`. Configure it now — retrofitting after PII is in a log aggregator means purging the aggregator. |
| Trace attributes | Never attach message content to OTel spans. Attach ids and lengths. |
| Error reporting | Scrub payloads before sending anywhere external. |
| Recordings | Opt-in per session, visibly indicated for the full duration, 30-day default expiry |
| Transcripts | Retained with the turn; deleted with the session |
| Model provider | Zero-retention / no-training API tier |
| Export | `GET /api/export` produces a full archive |
| Deletion | `DELETE /api/account/data` cascades across Postgres and S3 |

```ts
// core/logging — configure before the first line of PII is written
{
  redact: {
    paths: [
      'req.headers.authorization',
      'req.body.content', 'req.body.transcript', 'req.body.arguments',
      '*.password', '*.token', '*.apiKey', '*.ciphertext',
      'res.body.items[*].content',
    ],
    censor: '[redacted]',
  },
}
```

## Input validation

Already correct in principle — zod contracts in `@mindos/shared` plus
`ZodValidationPipe` — and extended to the new surfaces:

| Surface | Validation |
|---|---|
| REST bodies | zod schema per route |
| WebSocket payloads | zod on every handler; **currently missing** on `agent.gateway.ts`, which only null-checks `transcript` |
| Tool arguments | `tool.parameters.safeParse` before execution |
| Internal endpoints | zod + token check |
| File uploads | MIME allowlist, size cap, magic-byte check (not just the declared type) |

WebSocket handlers are the weak spot in the current code. `onAsk` accepts
`AgentAskPayload` as a type assertion with no runtime validation — a malformed
payload reaches the agent loop. Every gateway handler should validate the same
way controllers do.

## Voice-specific concerns

| Concern | Control |
|---|---|
| LiveKit tokens | 15-minute TTL, single room grant, no `roomAdmin`, no `roomCreate` |
| Room isolation | One session per room; rooms are never reused |
| Recording consent | Explicit opt-in per session, persistent UI indicator |
| Transcript leakage | Transcripts never appear in logs or traces |
| STT/TTS vendors | Zero-retention agreements; audio is not used for training |
| Worker access | Voice worker has no database credentials — it reaches data only through the API's internal endpoints |

The last row is a real containment boundary. The voice worker terminates
untrusted audio from the network; giving it direct Postgres access would make it
a much more valuable target for very little architectural gain.

## Dependency and supply chain

- `pnpm audit` and `pip-audit` in CI, failing on high/critical
- Trivy scan of container images before push
- Dependabot on a weekly cadence
- Pinned base images by digest, not tag
- SBOM generated per build and retained with the release artifact

Detail in [10-cicd.md](10-cicd.md).

## If authentication is ever enabled

The groundwork is deliberately preserved so this is additive:

1. `Session`/`Account`/`Verification` tables already exist and match Better Auth.
2. Every repository already filters by `userId`.
3. `@CurrentUser()` already exists as the injection point —
   `apps/api/src/auth/decorators/current-user.decorator.ts` resolves to the
   local user today and would resolve from a token instead.
4. `ws-auth.ts` already has the handshake seam.

The work would be: enable the auth provider, replace the two resolution points,
add a global guard with an `@Public()` escape hatch, and add `organizationId`
if multi-tenancy is wanted. No query rewriting. That is the entire return on
keeping `userId` scoping in single-user mode, and it is why dropping it would be
a mistake.
