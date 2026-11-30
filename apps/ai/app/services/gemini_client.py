"""Async Gemini wrappers: embeddings, streaming chat, and a free-tier budget.

This is the Python counterpart to `packages/gemini`. The two are deliberately
separate implementations of the same policy rather than a shared service —
the AI service owns the pgvector write path and must not take a network hop
through NestJS to embed a chunk — but they MUST agree on the embedding model
and dimensionality. A mismatch does not raise; it silently returns nonsense
neighbours, which is far harder to notice than a crash.
"""
from __future__ import annotations

import asyncio
import logging
import math
import re
import time
from collections.abc import AsyncIterator, Sequence
from typing import Literal

from google import genai
from google.genai import types
from google.genai.errors import APIError, ClientError, ServerError

from ..config import get_settings
from ..schemas import ChatTurn

logger = logging.getLogger("mindos.ai.gemini")

TaskType = Literal[
    "RETRIEVAL_QUERY",
    "RETRIEVAL_DOCUMENT",
    "SEMANTIC_SIMILARITY",
    "CLASSIFICATION",
    "CLUSTERING",
]

# The embeddings endpoint rejects larger payloads outright.
_MAX_EMBED_BATCH = 100

_MAX_ATTEMPTS = 3

# Models observed to reject a `thinking_config`. Discovered once per process.
_THINKING_UNSUPPORTED: set[str] = set()

_client: genai.Client | None = None


def client() -> genai.Client:
    global _client
    if _client is None:
        _client = genai.Client(api_key=get_settings().gemini_api_key)
    return _client


class RateLimiter:
    """Per-model token bucket for the free tier.

    The free tier enforces requests-per-minute server-side across every process
    sharing the key. Queueing locally before dialling out is strictly better
    than discovering the ceiling as a 429: the request still goes through, just
    a moment later, instead of failing and burning another request on a retry.

    Per-process and intentionally conservative — see the note in
    `packages/gemini/src/rate-limiter.ts` for why this is not distributed.
    """

    def __init__(self, rpm: int) -> None:
        self._interval = 60.0 / max(1, rpm)
        self._lock = asyncio.Lock()
        self._next_slot = 0.0

    async def acquire(self) -> None:
        async with self._lock:
            now = time.monotonic()
            wait = self._next_slot - now
            # Reserve this caller's slot before releasing the lock, so
            # concurrent callers stack up instead of all computing the same
            # wait and then firing together.
            self._next_slot = max(now, self._next_slot) + self._interval
        if wait > 0:
            await asyncio.sleep(wait)

    def penalize(self, retry_after_s: float) -> None:
        """Fold a server 429 back into local state."""
        self._next_slot = max(self._next_slot, time.monotonic() + retry_after_s)


_limiters: dict[str, RateLimiter] = {}


def _limiter(model: str) -> RateLimiter:
    if model not in _limiters:
        settings = get_settings()
        rpm = (
            settings.gemini_embed_rpm
            if "embedding" in model
            else settings.gemini_chat_rpm
        )
        _limiters[model] = RateLimiter(rpm)
    return _limiters[model]


_RETRY_DELAY_RE = re.compile(r"'?retryDelay'?\s*:\s*'?(\d+(?:\.\d+)?)s", re.IGNORECASE)


def _retry_after_seconds(exc: APIError) -> float | None:
    """Google returns a RetryInfo detail carrying the real quota window.

    Honouring it beats guessing a backoff, because it reflects the server's
    actual window rather than our model of it.
    """
    match = _RETRY_DELAY_RE.search(str(exc))
    if match:
        return float(match.group(1))
    return None


async def _with_retry(model: str, coro_factory):  # noqa: ANN001, ANN202
    """Budget-aware retry around a single Gemini call."""
    last: Exception | None = None

    for attempt in range(1, _MAX_ATTEMPTS + 1):
        await _limiter(model).acquire()
        try:
            return await coro_factory()
        except ClientError as exc:
            last = exc
            # 429 is traffic shaping and worth waiting out; every other 4xx is
            # our bug and will fail identically on retry.
            if exc.code != 429 or attempt == _MAX_ATTEMPTS:
                raise
            delay = _retry_after_seconds(exc) or 2**attempt
            _limiter(model).penalize(delay)
            logger.warning(
                "gemini %s rate limited (attempt %d), waiting %.1fs", model, attempt, delay
            )
            await asyncio.sleep(delay)
        except ServerError as exc:
            last = exc
            if attempt == _MAX_ATTEMPTS:
                raise
            delay = 2**attempt * 0.25
            logger.warning("gemini %s upstream error, retrying in %.2fs", model, delay)
            await asyncio.sleep(delay)

    raise last if last else RuntimeError("gemini call failed")


def _l2_normalize(values: Sequence[float]) -> list[float]:
    """Normalise to unit length.

    Required at a non-default `output_dimensionality`: truncating a Matryoshka
    embedding leaves it un-normalised, and cosine distance over un-normalised
    vectors is not the similarity pgvector's `<=>` operator assumes it is
    computing.
    """
    magnitude = math.sqrt(sum(v * v for v in values))
    if magnitude == 0:
        return list(values)
    return [v / magnitude for v in values]


async def embed_batch(
    texts: list[str],
    task_type: TaskType = "RETRIEVAL_DOCUMENT",
) -> list[list[float]]:
    """Embed texts, preserving input order.

    `task_type` is not cosmetic: this model family embeds queries and documents
    into deliberately asymmetric spaces, so embedding a question as a document
    degrades recall with no error to notice.
    """
    if not texts:
        return []

    settings = get_settings()
    model = settings.gemini_embedding_model
    out: list[list[float]] = []

    for start in range(0, len(texts), _MAX_EMBED_BATCH):
        batch = texts[start : start + _MAX_EMBED_BATCH]

        async def call(batch: list[str] = batch):  # noqa: ANN202
            return await client().aio.models.embed_content(
                model=model,
                contents=batch,  # type: ignore[arg-type]
                config=types.EmbedContentConfig(
                    task_type=task_type,
                    output_dimensionality=settings.gemini_embedding_dim,
                ),
            )

        response = await _with_retry(model, call)
        embeddings = response.embeddings or []
        if len(embeddings) != len(batch):
            # A short response silently misaligns vectors with their source
            # text, poisoning retrieval in a way nothing downstream can detect.
            raise RuntimeError(
                f"embedding count mismatch: sent {len(batch)}, got {len(embeddings)}"
            )
        out.extend(_l2_normalize(e.values or []) for e in embeddings)

    return out


async def embed_query(text: str) -> list[float]:
    """Embed a search query. Thin, but it keeps the task type off call sites."""
    vectors = await embed_batch([text], task_type="RETRIEVAL_QUERY")
    return vectors[0] if vectors else []


def _to_contents(messages: list[ChatTurn]) -> tuple[str | None, list[types.Content]]:
    """Split OpenAI-shaped turns into Gemini's (systemInstruction, contents).

    Two incompatibilities are handled here rather than at every call site:
    Gemini has no `system` role (system text is a separate top-level field),
    and its assistant role is named `model`.
    """
    system_parts: list[str] = []
    contents: list[types.Content] = []

    for message in messages:
        if message.role == "system":
            system_parts.append(message.content)
            continue
        role = "model" if message.role == "assistant" else "user"
        contents.append(
            types.Content(role=role, parts=[types.Part(text=message.content)])
        )

    system = "\n\n".join(p for p in system_parts if p.strip()) or None
    return system, contents


async def stream_chat(model: str, messages: list[ChatTurn]) -> AsyncIterator[str]:
    """Yield reply text as it arrives.

    Streaming is the only supported mode here. The assistant must start
    speaking before generation completes, and a second non-streaming code path
    is how the two silently diverge.
    """
    settings = get_settings()
    system, contents = _to_contents(messages)

    def _config(with_thinking: bool) -> types.GenerateContentConfig:
        kwargs: dict[str, object] = {
            "system_instruction": system,
            "temperature": settings.gemini_temperature,
            "max_output_tokens": settings.gemini_max_output_tokens,
        }
        if with_thinking:
            # Thinking tokens bill as output and can multiply a short reply
            # several times over. On a free tier that is the difference
            # between a working assistant and an exhausted quota.
            kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
        return types.GenerateContentConfig(**kwargs)  # type: ignore[arg-type]

    async def call(with_thinking: bool = True):  # noqa: ANN202
        return await client().aio.models.generate_content_stream(
            model=model,
            contents=contents,  # type: ignore[arg-type]
            config=_config(with_thinking),
        )

    # Retries wrap opening the stream only. Once text has been emitted
    # downstream, replaying would duplicate speech the user already heard.
    #
    # Thinking-budget support is inconsistent across model families: the 2.5
    # series accepts `thinking_budget=0`, several 3.x models reject the field
    # with a bare 400 that names no offending parameter. Try, then remember the
    # refusal — one wasted request per model per process, correct thereafter.
    use_thinking = model not in _THINKING_UNSUPPORTED
    try:
        stream = await _with_retry(model, lambda: call(use_thinking))
    except ClientError as exc:
        if not use_thinking or exc.code != 400:
            raise
        logger.info("model %s rejects thinking_config; retrying without", model)
        _THINKING_UNSUPPORTED.add(model)
        stream = await _with_retry(model, lambda: call(False))

    async for chunk in stream:
        for part in _iter_parts(chunk):
            # A thought part is reasoning, not reply — speaking it would leak.
            if getattr(part, "thought", False):
                continue
            text = getattr(part, "text", None)
            if text:
                yield text


def _iter_parts(chunk: object):  # noqa: ANN202
    candidates = getattr(chunk, "candidates", None) or []
    for candidate in candidates:
        content = getattr(candidate, "content", None)
        yield from getattr(content, "parts", None) or []


__all__ = ["embed_batch", "embed_query", "stream_chat", "client"]
