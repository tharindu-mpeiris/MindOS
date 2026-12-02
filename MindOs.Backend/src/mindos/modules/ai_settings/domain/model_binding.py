"""Which concrete model a conversation runs on: exactly one of three shapes.

Consumers branch with ``match`` and finish with ``assert_never``, so mypy reports every
place that needs updating when a provider is added.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True, slots=True)
class GeminiBinding:
    """Call Gemini directly with this key.

    Attributes:
        model: Gemini model id, e.g. ``gemini-3.5-flash``.
        api_key: Plaintext key, in memory only. Hidden from ``repr``.
    """

    model: str
    api_key: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class AnthropicBinding:
    """Call Claude directly with this key.

    Attributes:
        model: Anthropic model id.
        api_key: Plaintext key, in memory only. Hidden from ``repr``.
    """

    model: str
    api_key: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class InferenceFallback:
    """No usable key: route the default model through LiveKit Inference instead.

    Attributes:
        model: LiveKit Inference model id, e.g. ``google/gemini-2.5-flash``.
        reason: Why the fallback was taken, for the agent to mention and for metrics.
    """

    model: str
    reason: str


type ModelBinding = GeminiBinding | AnthropicBinding | InferenceFallback
"""A resolved model choice."""
