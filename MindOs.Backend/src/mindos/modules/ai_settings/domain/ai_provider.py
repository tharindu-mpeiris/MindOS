"""The language-model providers a user can choose."""

from __future__ import annotations

from enum import StrEnum


class AiProvider(StrEnum):
    """A supported LLM provider. The value is the wire and storage name."""

    GEMINI = "gemini"
    ANTHROPIC = "anthropic"
