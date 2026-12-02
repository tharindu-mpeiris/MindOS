# MindOs.Backend — one image, three commands:
#   api      uvicorn mindos.bootstrap.api:create_app --factory   (default)
#   migrate  alembic upgrade head
#   voice    python -m mindos.bootstrap.worker start
#
# Build context is the repo root, like the other services in docker-compose.yml.

FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.11.19 /uv /bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never

# Dependencies first, so code changes don't invalidate the dependency layer.
COPY MindOs.Backend/pyproject.toml MindOs.Backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY MindOs.Backend/src ./src
COPY MindOs.Backend/migrations ./migrations
COPY MindOs.Backend/alembic.ini ./
RUN uv sync --frozen --no-dev


FROM python:3.13-slim AS runtime
RUN useradd --create-home --uid 10001 mindos
WORKDIR /app
COPY --from=build --chown=mindos:mindos /app /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER mindos
# VAD and turn-detector weights, fetched once at build time (no secrets needed). Stored in
# the mindos user's cache, so the worker starts without downloading anything.
RUN python -m mindos.bootstrap.worker download-files
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["uvicorn", "mindos.bootstrap.api:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
