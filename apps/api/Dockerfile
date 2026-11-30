# syntax=docker/dockerfile:1
FROM node:20-alpine AS base
# openssl before the install, not after: Prisma picks its engine binary by
# sniffing the libssl version, and on Alpine without this it guesses
# openssl-1.1.x, downloads that engine, and then fails to load it at runtime
# ("Could not parse schema engine response").
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ── deps: this layer is cached unless a manifest changes ─────────────────────
# Every workspace manifest is copied, not just this app's. pnpm resolves
# `workspace:*` links across the whole workspace, so a missing manifest fails
# the install — @mindos/gemini is a direct dependency of the API. Listing them
# all also makes this layer byte-identical to the web/worker deps layer, so
# Docker reuses one cached install for all three.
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
# Order matters: the apps consume the compiled dist/ of the libraries, not
# their source. Building the API first would compile against stale output.
RUN pnpm --filter @mindos/shared build \
 && pnpm --filter @mindos/database build \
 && pnpm --filter @mindos/gemini build \
 && pnpm --filter @mindos/api build \
 && pnpm deploy --filter @mindos/api --prod /out

# ── migrate ─────────────────────────────────────────────────────────────────
# Applies Prisma migrations, then exits. Kubernetes runs this as a Job before
# the rollout. It reuses the `build` stage — which already has the Prisma CLI
# (a devDependency, so absent from the runtime image) and the prisma/ folder —
# so it costs no extra build time when the API image was just built.
FROM build AS migrate
WORKDIR /app/packages/database
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ── runtime ─────────────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
# @prisma/client loads the query engine here too — same libssl requirement.
RUN apk add --no-cache openssl
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app

COPY --from=build --chown=app:app /out ./

# The generated Prisma client lives outside node_modules, so `pnpm deploy`
# does not carry it. Without this the container starts and then fails on the
# first query.
COPY --from=build --chown=app:app /app/packages/database/generated \
     ./node_modules/@mindos/database/generated

USER app
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
