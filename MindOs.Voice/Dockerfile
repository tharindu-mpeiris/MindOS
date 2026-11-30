# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f MindOs.Voice/Dockerfile .
FROM python:3.12-slim AS runtime

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY MindOs.Voice/pyproject.toml ./
COPY MindOs.Voice/app ./app
RUN pip install --no-cache-dir .

# Bake the VAD, turn-detector and noise-cancellation weights into the image.
# Fetching them on the first job adds tens of seconds to a cold start, which
# defeats autoscaling: a new worker would arrive exactly when it is too slow
# to take the call.
RUN python -m app.main download-files

RUN useradd -m -u 1001 app && chown -R app:app /app
USER app

# The long drain is set on the server (drain_timeout) and the Deployment's
# grace period — a deploy must never cut off a live conversation.
CMD ["python", "-m", "app.main", "start"]
