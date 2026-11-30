# syntax=docker/dockerfile:1
FROM node:20-alpine AS base
# openssl before the install: Prisma selects its engine binary by sniffing the
# libssl version, and on Alpine without this it guesses openssl-1.1.x and then
# fails to load that engine at runtime.
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# Every workspace manifest is copied, not just this app's. pnpm resolves
# `workspace:*` links across the whole workspace, so a missing manifest fails
# the install — @mindos/gemini is a direct dependency of the worker. Listing
# them all also makes this layer byte-identical to the api/web deps layer, so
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

FROM deps AS build
COPY . .
RUN pnpm --filter @mindos/shared build \
 && pnpm --filter @mindos/database build \
 && pnpm --filter @mindos/gemini build \
 && pnpm --filter @mindos/worker build \
 && pnpm deploy --filter @mindos/worker --prod /out

FROM node:20-alpine AS runtime
ENV NODE_ENV=production
# @prisma/client loads the query engine here too — same libssl requirement.
RUN apk add --no-cache openssl
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app

COPY --from=build --chown=app:app /out ./
COPY --from=build --chown=app:app /app/packages/database/generated \
     ./node_modules/@mindos/database/generated

USER app

# No HTTP port — this process only consumes queues. Liveness is a process
# check, not a probe.
CMD ["node", "dist/main.js"]
