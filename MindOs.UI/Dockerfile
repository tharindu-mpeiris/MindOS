# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f MindOs.UI/Dockerfile .

# ── Build ───────────────────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app

# Dependencies first, from the lockfile alone, so this layer is cached until a
# dependency actually changes.
COPY MindOs.UI/package.json MindOs.UI/package-lock.json ./
RUN npm ci

# Vite inlines VITE_* values at build time, so they are build arguments, not
# runtime environment. Only public identifiers belong here — never a secret.
ARG VITE_GOOGLE_CLIENT_ID=""
ARG VITE_MICROSOFT_CLIENT_ID=""
ARG VITE_MICROSOFT_TENANT="common"
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_MICROSOFT_CLIENT_ID=$VITE_MICROSOFT_CLIENT_ID \
    VITE_MICROSOFT_TENANT=$VITE_MICROSOFT_TENANT \
    VITE_ENABLE_QUERY_DEVTOOLS=false

COPY MindOs.UI/ ./
# Same gate as CI: type-check, then build.
RUN npm run build

# ── Serve ───────────────────────────────────────────────────────────────────
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY MindOs.UI/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
