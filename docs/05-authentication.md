# 05 — Authentication

Sign-in with Google or Microsoft, a short-lived JWT for the API, a rotating refresh
token in an http-only cookie, and an idle timeout the user is warned about.

**This is new.** The previous system had authentication deliberately switched off —
`apps/api/src/auth/local-user.ts` upserted one user and `@CurrentUser()` returned it
for every request. There was no sign-in UI, no OAuth, no session. The schema already
modelled `sessions`, `accounts` and `verifications` in the OAuth shape, unused.

---

## The flow

```
Browser                    MindOs.Service                     Provider
   │
   │  GET /api/auth/providers
   │ ──────────────────────────►  which providers are configured
   │ ◄──────────────────────────
   │
   │  click → GET /api/auth/signin/google
   │ ──────────────────────────►  Challenge
   │ ◄───────────────────────────────────────── 302 ──────────►
   │                                                   consent screen
   │ ◄─────────────────────────────────────────────────────────
   │  POST /api/auth/callback/google
   │ ──────────────────────────►  reads the transient cookie,
   │                              dispatches SignInWithExternalProvider
   │                              → find or create user
   │                              → link the account
   │                              → open a session
   │                              → issue tokens
   │ ◄──────────────────────────  302 to the client, Set-Cookie: mindos_rt
   │
   │  POST /api/auth/refresh      (cookie travels automatically)
   │ ──────────────────────────►
   │ ◄──────────────────────────  access token + user + session status
```

The seam matters: **the API layer owns the OAuth protocol, the application layer
owns the domain.** By the time `SignInWithExternalProviderCommand` is dispatched the
provider's claims are verified. That is why the integration tests can exercise the
entire sign-in path without provider credentials, and why swapping a provider later
touches one file.

---

## Client-side sign-in

The alternative to the redirect round trip above, chosen per provider by the client
`.env`: a provider whose `VITE_<PROVIDER>_CLIENT_ID` is set signs in in the browser.

```
Browser                                   MindOs.Service
   │  Google Identity Services button / MSAL popup
   │  → provider ID token
   │
   │  POST /api/auth/token/{provider}  { idToken }
   │ ─────────────────────────────────►  ExternalIdTokenValidator
   │                                     → signature (provider JWKS), issuer,
   │                                       audience = our client id, lifetime
   │                                     → SignInWithExternalProvider (same command)
   │ ◄─────────────────────────────────  access token + user + session,
   │                                     Set-Cookie: mindos_rt
```

Everything after verification — user lookup, account linking, session, tokens,
cookie — is the same command and the same code as the callback, so the two paths
cannot drift apart.

- **No secret anywhere in the client.** `VITE_` values are compiled into the public
  bundle; only client ids, which are public by design, go there.
- **The audience check is the security boundary.** The service accepts a token only
  if it was minted for its own `Authentication:<Provider>:ClientId`, so the client
  and the service must be configured with the same id. A client id alone enables
  this flow on the service; the server redirect flow still needs the secret.
- **Microsoft's multi-tenant issuer** is `https://login.microsoftonline.com/{tenantid}/v2.0`
  in the `common` metadata. The validator substitutes the token's own `tid` and
  then requires an exact match, rather than accepting any Microsoft-looking issuer.
- **MSAL needs a real redirect page.** MSAL v5 requires its redirect URI to run the
  redirect bridge, so `auth-redirect.html` is a second Vite entry with its own
  one-kilobyte bundle, not the app.
- **Accepted limit:** the service does not issue a nonce, so an ID token is
  replayable here until it expires (about an hour). Obtaining one already means
  having signed in as that user to this app, and the session it opens is that
  user's own.

## Email verification and account linking

A user is keyed on their email address, and a second provider joins an existing
account by matching it. So the address counts only when the provider vouches for it:

- **Google** — the `email_verified` claim must be `true`. An absent claim is not trusted.
- **Microsoft, personal accounts** (tenant `9188040d-…`) — verified by Microsoft.
- **Microsoft, work and school accounts** — the `email` claim is whatever that
  tenant's admin typed in, so any tenant can assert any address (the "nOAuth"
  takeover). It counts only when the **`xms_edov`** optional claim is true, meaning
  the tenant has verified the address's domain. An address taken from
  `preferred_username` never counts.

`ExternalEmailTrust` holds these rules; the sign-in handler applies them:

| Situation | Outcome |
|---|---|
| Subject already linked | Signs in, whatever the address says |
| Unverified address, no linked account | Refused — `identity.external_email_unverified` |
| Verified address matching an account that never verified it | Refused — `identity.account_email_unverified` |
| Verified address matching a verified account | Linked |
| Verified address, no account | Provisioned |

**Microsoft work accounts need `xms_edov`.** In the app registration open *Token
configuration → Add optional claim → ID*, and add `xms_edov` (and `email`).
Without it, a work account that is not already linked is refused.

Rows provisioned before this check existed are not revisited. An account created
from an unverified Microsoft address keeps `email_verified = true` from the old rule.

## Three schemes

| Scheme | Job |
|---|---|
| `Bearer` (default) | Validates the access token on API requests |
| `External` (cookie) | Carries an external sign-in from the provider callback to the endpoint that completes it |
| `Google` / `Microsoft` (OIDC) | The provider handshake; both sign into `External` |

The `External` cookie is not a session. It exists for the milliseconds between the
provider redirecting back and the callback reading its claims, and the callback
deletes it immediately. It is `SameSite=Lax` because the callback is a cross-site
navigation and `Strict` would withhold the cookie on exactly that request.

Both providers use `AddOpenIdConnect` rather than a provider-specific package — one
code path, authorization code flow with PKCE. Implicit and hybrid put tokens in the
redirect URL, where they reach browser history and referrers.

---

## Tokens

**Access token** — a JWT, 15 minutes, carrying `sub`, `email`, `role` and `sid`. The
session claim is what lets a request be tied to a session without a database read,
which is what makes idle-activity tracking cost one Redis write.

Clock skew tolerance is **zero**. The default five minutes would extend every token's
usable life by five minutes, defeating the point of keeping it short.

**Refresh token** — 256 bits of opaque randomness, base64url. Not a JWT: its only
job is to be presented back and matched, and making it a JWT would put claims in a
long-lived credential for nothing.

Only the SHA-256 hash is stored. The plaintext exists in one response and the
client's cookie, nowhere else.

### The cookie

```
mindos_rt   HttpOnly   Secure (outside localhost)   SameSite=Lax   Path=/api/auth
```

`HttpOnly` so script cannot read it — a stolen XSS payload cannot exfiltrate the
long-lived credential. The path is narrowed to `/api/auth` so it is not attached to
every API request and cannot leak through one that logs its headers.

The access token is deliberately **not** persisted anywhere; the client holds it in
memory and gets a new one from this cookie. A reload starts tokenless until the
first refresh.

---

## Rotation and replay detection

Every refresh issues a new token and retains the hash of the one it replaced:

```csharp
public string  RefreshTokenHash          { get; private set; }
public string? PreviousRefreshTokenHash  { get; private set; }
```

Presenting the previous token is a replay. The session is revoked as
`TokenReuseDetected` and **both** parties must sign in again — which of them is
genuine cannot be determined, so the session goes.

This is what makes reuse *detectable* rather than merely suspected. The realistic
attack is a single-step replay: a token is stolen, the genuine client refreshes
first and rotates it, and the attacker then presents what it captured. Without the
previous hash that presentation is indistinguishable from an unknown token, and the
session would be left running for the attacker's next attempt.

**Accepted limit:** one generation is tracked, not a full family. A two-step-old
token is not recognised. A full family would need a separate store and buys little
against the realistic attack.

---

## Sessions and the idle timeout

Two independent expiries:

| | Where | Default |
|---|---|---|
| Absolute lifetime | stored as a deadline | 30 days |
| Idle timeout | **computed**, not stored | 30 minutes |

Storing only the absolute deadline is deliberate. Because the idle check is
computed from `last_seen_at` against the configured window, **changing the idle
timeout takes effect immediately for every live session** rather than only for new
ones.

### Activity is tracked in Redis, not the database

Every authenticated request is activity. Persisting it would mean a row update per
request — the single most expensive thing the API could do on its hottest path, to
maintain a value that only matters to the minute.

So: the cached instant is the authority while present, the stored `last_seen_at` is
the fallback, and it is written through on refresh. A cache loss costs at most one
access-token lifetime of recorded activity. The entry's own TTL is the idle window
plus a minute — so an expired session is still readable once, which is what lets the
refresh path report *"signed out for inactivity"* rather than a bare rejection.

### What the user sees

The client runs its own countdown from `lastSeenAt` and `idleTimeout`, both sent
with every refresh. It warns two minutes out in a modal dialog, and signs out when
it reaches zero.

The countdown has to be client-side: polling to ask how long is left would itself be
activity and reset the timer being measured.

The server remains the authority. It ends the session on the next refresh regardless
of what the client does; the client half only means the user is told before it
happens rather than discovering it on their next click.

---

## Where validity is actually checked

Only at refresh. Access tokens are verified by signature alone — no database read
per request. Revocation, the absolute expiry and the idle timeout all take effect
when the access token is next exchanged.

**The consequence is explicit:** a revoked session keeps working for up to one
access-token lifetime. That is why the lifetime is 15 minutes. Checking revocation
per request would mean a database or cache read on every call, and the trade was
made knowingly.

---

## Configuring a provider

The login page shows no buttons until credentials exist. `IAuthProviderCatalog`
reports only providers with both a client id and secret, because a provider that
cannot complete a sign-in should not be offered a button that fails after the click.

Development values go in `appsettings.Development.json`:

```json
"Authentication": {
  "Google":    { "ClientId": "", "ClientSecret": "" },
  "Microsoft": { "ClientId": "", "ClientSecret": "", "Tenant": "common" }
}
```

Redirect URIs to register:

```
http://localhost:5080/api/auth/callback/google
http://localhost:5080/api/auth/callback/microsoft
```

Google credentials: <https://console.cloud.google.com/apis/credentials>
Microsoft: <https://entra.microsoft.com>

**Production reads secrets from the environment**, never from a committed file:

```
Authentication__SigningKey=<at least 32 bytes>
Authentication__Google__ClientSecret=...
```

The signing key in `appsettings.Development.json` is a placeholder and is rejected
at startup if shorter than 32 bytes, because HMAC-SHA256 takes a 256-bit key and a
shorter one would otherwise be silently padded.

---

## Endpoints

| | |
|---|---|
| `GET /api/auth/providers` | Which providers to offer. Anonymous |
| `GET /api/auth/signin/{provider}` | Starts the OAuth round trip |
| `GET /api/auth/callback/{provider}` | Completes it, opens a session |
| `POST /api/auth/token/{provider}` | Verifies a client-side ID token, opens a session |
| `POST /api/auth/refresh` | Exchanges the cookie for an access token |
| `POST /api/auth/signout` | Ends the session; `?everywhere=true` ends all |
| `GET /api/auth/me` | The signed-in user |
| `POST /api/auth/heartbeat` | Records activity |

Failures are reported vaguely on purpose. Unknown token, revoked session and expired
session all return `identity.refresh_token_invalid`. Only the idle timeout is
explained, because the UI tells the user about that one.
