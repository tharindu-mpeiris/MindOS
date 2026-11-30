# syntax=docker/dockerfile:1
#
# MindOS Web — Next.js 15 (standalone output).
#
# Build from the REPO ROOT, not from apps/web:
#   docker build -f apps/web/Dockerfile -t mindos/web:dev .
#
# NEXT_PUBLIC_* values are compiled into the browser bundle, so they are build
# args, not runtime env. The defaults match the ports the local Kubernetes
# Services publish on localhost.

FROM node:20-alpine AS base
# Not needed by Next.js, but it keeps this stage byte-identical to the api and
# worker base stages, so all three share one cached dependency layer.
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ── deps ────────────────────────────────────────────────────────────────────
# Every workspace manifest is copied, not just this app's. pnpm resolves
# `workspace:*` links across the whole workspace, so a missing manifest fails
# the install. Listing them all also makes this layer byte-identical to the
# api/worker deps layer, so Docker reuses one cached install for all three.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json          apps/api/
COPY apps/web/package.json          apps/web/
COPY apps/worker/package.json       apps/worker/
COPY packages/config/package.json   packages/config/
COPY packages/database/package.json packages/database/
COPY packages/gemini/package.json   packages/gemini/
COPY packages/shared/package.json   packages/shared/
RUN pnpm install --frozen-lockfile

# ── build ───────────────────────────────────────────────────────────────────
FROM deps AS build
COPY . .

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_WS_URL=ws://localhost:4000
ARG NEXT_PUBLIC_LOCAL_USER_NAME=Demo User
ARG NEXT_PUBLIC_LIVEKIT_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL \
    NEXT_PUBLIC_LOCAL_USER_NAME=$NEXT_PUBLIC_LOCAL_USER_NAME \
    NEXT_PUBLIC_LIVEKIT_URL=$NEXT_PUBLIC_LIVEKIT_URL \
    NEXT_TELEMETRY_DISABLED=1

# `next.config.mjs` transpiles @mindos/shared, but resolution still goes through
# its package.json `main`, which points at dist/. So it has to be built first.
# `mkdir public` keeps the runtime COPY below valid even though the app has no
# static assets today.
RUN pnpm --filter @mindos/shared build \
 && mkdir -p apps/web/public \
 && pnpm --filter @mindos/web build

# ── runtime ─────────────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app

# `output: 'standalone'` traces the exact files needed and emits a self-contained
# tree — no pnpm, no workspace, no dev dependencies in the final image.
COPY --from=build --chown=app:app /app/apps/web/.next/standalone ./
COPY --from=build --chown=app:app /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=app:app /app/apps/web/public ./apps/web/public

USER app
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://localhost:3001/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]
