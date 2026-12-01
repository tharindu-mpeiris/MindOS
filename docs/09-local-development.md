# 09 — Local development

---

## Prerequisites

| | Version | |
|---|---|---|
| .NET SDK | 10.0+ | `dotnet --version` |
| Node | 20.19+ | `node --version` |
| Docker | any current | needed for PostgreSQL, Redis and the integration tests |
| Python | 3.11+ | only for the voice service |

---

## Everything in containers

The quickest way to run the whole platform is the `mindos` Compose project:

```bash
cp .env.example .env      # set AUTH_SIGNING_KEY at minimum
docker compose up -d --build
```

The UI is at `http://localhost:5173` and the API at `http://localhost:5080`. Migrations
run automatically in the one-shot `mindos-migrate` container, which also creates the
`mindos_service` database if it is missing. The API waits for that container to
succeed. The API runs with `ASPNETCORE_ENVIRONMENT=Production`, so Scalar is not
exposed. Run the API from the IDE (below) when you need it.

The rest of this guide runs the apps outside containers, for debugging and hot reload.

---

## First run

### 1. Data plane

```bash
docker compose up -d postgres redis
```

PostgreSQL 16 with pgvector on 5432, Redis 7 on 6379. The init script creates the
`vector`, `pg_trgm` and `uuid-ossp` extensions on first start.

Check it came up:

```bash
docker compose ps
```

### 2. Database

The service's database is **`mindos_service`**, separate from the legacy `mindos`
so both stacks can run side by side.

```bash
docker exec mindos-postgres psql -U mindos -d postgres -c "CREATE DATABASE mindos_service OWNER mindos;"
```

```bash
cd MindOs.Service
dotnet ef database update \
  --project src/MindOs.Service.Infrastructure \
  --startup-project src/MindOs.Service.Infrastructure
```

### 3. Backend

```bash
cd MindOs.Service
dotnet run --project src/MindOs.Service.Api
```

`http://localhost:5080`. In development the OpenAPI document is at `/openapi/v1.json`
and a Scalar UI at `/scalar/v1`.

### 4. Frontend

```bash
cd MindOs.UI
npm install
npm run dev
```

`http://localhost:5173`. The dev server proxies `/api` and `/hubs` to the backend so
both share an origin — which is what makes the refresh cookie first-party rather
than third-party, and what stops a browser blocking third-party cookies from
silently breaking sign-in.

---

## Signing in

**The login page shows no buttons until you configure a provider.** That is correct
behaviour, not a bug: the server decides which providers to offer, and a button that
could only fail is worse than no button.

There are two ways to sign in, and each provider can use either.

### Client-side (configured in the client `.env`)

The browser runs the provider's own SDK — Google Identity Services, or MSAL for
Microsoft — and hands the resulting ID token to `POST /api/auth/token/{provider}`,
which verifies it and opens the session. Only client **ids** are involved; no secret.

1. Google: create an OAuth client of type *Web application* and add
   `http://localhost:5173` under **Authorized JavaScript origins**.
2. Microsoft: register an app, add a **Single-page application** platform with the
   redirect URI `http://localhost:5173/auth-redirect.html`. Under **Token
   configuration**, add the optional ID-token claims `email` and `xms_edov` — without
   `xms_edov`, work and school accounts are refused because their address cannot be
   shown to be verified (personal accounts work either way).
3. Put the ids in `MindOs.UI/.env` (copy `.env.example`):

   ```
   VITE_GOOGLE_CLIENT_ID=…apps.googleusercontent.com
   VITE_MICROSOFT_CLIENT_ID=…
   VITE_MICROSOFT_TENANT=common
   ```

4. Put the **same** ids in the service, which checks every token's audience against
   them — no secret needed for this flow:

   ```bash
   cd MindOs.Service/src/MindOs.Service.Api
   dotnet user-secrets set "Authentication:Google:ClientId" "…"
   dotnet user-secrets set "Authentication:Microsoft:ClientId" "…"
   ```

Restart both. A provider with a client id in the `.env` uses this flow; one without
falls back to the server redirect flow below.

### Server redirect

Register an app with Google or Microsoft and set the redirect URI:

```
http://localhost:5080/api/auth/callback/google
http://localhost:5080/api/auth/callback/microsoft
```

Then fill in `MindOs.Service/src/MindOs.Service.Api/appsettings.Development.json`:

```json
"Authentication": {
  "Google": { "ClientId": "…", "ClientSecret": "…" }
}
```

Restart the API. The button appears.

- Google: <https://console.cloud.google.com/apis/credentials>
- Microsoft: <https://entra.microsoft.com>

Full configuration reference is in [05 — Authentication](05-authentication.md).

---

## Day-to-day

```bash
# backend
cd MindOs.Service
dotnet build                 # must be warning-free
dotnet test                  # 104: 73 domain, 9 application, 22 integration

# frontend
cd MindOs.UI
npm run typecheck
npm run lint
npm run build
npm run dev
```

The integration tests start their own PostgreSQL and Redis containers, so **Docker
must be running**. They do not touch `mindos_service`.

If Docker is down, all 22 integration tests fail at once with container start-up
errors. That looks like a regression and is not one — check the daemon first.

### Adding a migration

```bash
cd MindOs.Service
dotnet ef migrations add <Name> \
  --project src/MindOs.Service.Infrastructure \
  --startup-project src/MindOs.Service.Infrastructure \
  --output-dir Persistence/Migrations
```

Point it at another database with `MINDOS_DESIGN_CONNECTION`.

### Adding a vertical slice

1. `Domain/Features/<Name>/` — the aggregate and its rules, plus a `<Name>Errors`
   class.
2. `Application/Features/<Name>/` — `Ports/`, `Commands/`, `Queries/`, `Dtos/`.
   Handlers are discovered by convention; no registration needed.
3. `Infrastructure/Persistence/Repositories/` — implement the ports.
   `Configurations/` — the EF mapping.
4. `Api/Endpoints/<Name>/` — a `Map<Name>Endpoints` extension, called from
   `Program.cs`.
5. `MindOs.UI/src/features/<name>/` — `api/`, `hooks/`, `components/`, `types.ts`,
   `index.ts`.

The conventions each layer follows are in [07 — Conventions](07-conventions.md).

---

## Running the legacy stack

Still needed for the slices that have not been ported, and as the behavioural
reference when porting one.

```bash
pnpm install
pnpm db:generate
pnpm --filter @mindos/database db:migrate:deploy
pnpm build
pnpm dev
```

It uses the `mindos` database and needs `GEMINI_API_KEY` in `.env`. The legacy
`docker-compose.yml` `ai` service still passes `OPENAI_API_KEY`, left over from
before the Gemini migration; Compose warns about it and it is unused.

---

## Troubleshooting

**`dotnet ef` warns that tools are older than the runtime.** Harmless if it
completes. `dotnet tool update --global dotnet-ef` to clear it.

**`dotnet test` says VSTest is no longer supported.** The `global.json` at the
solution root opts into Microsoft.Testing.Platform, which .NET 10 requires. Run
`dotnet test` from `MindOs.Service/` so the SDK finds it.

Note that SDK 10.0.400 reads this opt-in from `global.json`, **not** from a
`dotnet.config` `[dotnet.test.runner]` section — that is the mechanism in later
SDKs and is silently ignored by this one, which is exactly how it looks configured
while doing nothing.

**`dotnet test` exits non-zero with "Zero tests ran".** A test project with no tests
is an error under Microsoft.Testing.Platform, not a pass. Either the project needs a
test or it should be removed.

**Build fails copying DLLs, "file in use".** The API is running and holding them.
Stop it first — on Windows,
`Get-Process MindOs.Service.Api | Stop-Process -Force`.

**Integration tests fail to start containers.** Docker is not running, or the
`pgvector/pgvector:pg16` image has not been pulled. `docker compose up -d postgres`
once will fetch it.

**The HUD shows "Live updates disconnected".** The API is down, or the access token
expired while the socket was open. The client reconnects automatically; if it does
not, check the API is on 5080 and that the Vite proxy is forwarding `/hubs`.

**Sign-in redirects back with `?error=…`.** The code is the server's stable error
code. `identity.provider_not_available` means no credentials are configured — for
the client-side flow, that the service has no `ClientId` for the provider;
`identity.external_token_invalid` means the ID token failed verification, almost
always because the client id in `MindOs.UI/.env` differs from the service's;
`identity.external_email_unverified` on a Microsoft work account means the
`xms_edov` optional claim is missing from the app registration;
`identity.external_sign_in_failed` means the provider refused the exchange — usually
a redirect URI that does not match what you registered.
