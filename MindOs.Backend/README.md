# MindOs.Backend

The MindOS backend: one Python package (`mindos`) built as a **modular monolith** with Clean
Architecture, DDD and vertical slices. It serves the desktop robot (sign-in, AI model
configuration, voice sessions). The design is in
[docs/architecture/14-desktop-robot.md](../docs/architecture/14-desktop-robot.md).

## Layout

```
src/mindos/
  bootstrap/        composition root: settings, container, FastAPI app, logging
  shared/           generic building blocks every module reuses
    domain/         Entity, AggregateRoot, Result, DomainEvent, Clock
    application/    Command/Query, Handler, Mediator, pipeline, ports, Dto, Validator
    infrastructure/ database + mapping, SqlAlchemyRepository, unit of work, Redis, crypto, HTTP
    presentation/   respond(), ProblemDetails, auth dependencies, rate_limited()
  modules/
    identity/       users, sessions, desktop PKCE sign-in (Google, Microsoft)
    ai_settings/    provider + model + encrypted keys, live model catalogs, model binding
    voice/          signed-in and guest sessions, LiveKit grants, turns, sweeper
      domain/            aggregates, value types, errors
      application/
        features/<use_case>/   command.py | query.py · handler.py · route.py
      infrastructure/    table mapping, repositories, adapters
      module.py          registers handlers and returns the router
      contracts.py       the only thing other modules may import
```

Adding a use case means adding a folder under `features/`, plus one `register` line in `module.py`.

## Run locally

```powershell
uv sync
```

```powershell
docker compose up -d postgres redis
```

```powershell
$env:DATABASE_URL = "postgresql+asyncpg://mindos:mindos_dev_password@localhost:5432/mindos_backend"; uv run alembic upgrade head
```

```powershell
uv run uvicorn mindos.bootstrap.api:create_app --factory --reload --port 8000
```

The voice worker is the same codebase with another entry point. It registers with LiveKit as
`mindos` and needs the `LIVEKIT_*` settings:

```powershell
uv run python -m mindos.bootstrap.worker start
```

OpenAPI docs are at http://localhost:8000/docs. Configuration comes from the repo-root `.env`
(see `.env.example`). `AUTH_SIGNING_KEY` and `SECRETS_MASTER_KEY` are required.

## Quality gate

```powershell
uv run ruff check . ; uv run ruff format --check . ; uv run mypy ; uv run lint-imports ; uv run pytest -q
```

- `ruff` covers lint, formatting, Google-style docstrings (`D`) and blocking calls in async code (`ASYNC`).
- `mypy --strict` checks the `mindos` package.
- `lint-imports` enforces the layer and module boundaries (also run by `tests/architecture`).
- `pytest` runs the unit tests (in-memory fakes) and the integration tests (the real app on SQLite).

## Migrations

```powershell
uv run alembic revision --autogenerate -m "describe the change"
```

Always review the generated file. Migrations use plain SQLAlchemy types and never import app code.
