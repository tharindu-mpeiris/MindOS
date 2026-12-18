"""Default model policy, built by the composition root from configuration."""

from __future__ import annotations

from dataclasses import dataclass, field

from mindos.modules.ai_settings.domain import AiProvider


@dataclass(frozen=True, slots=True)
class AiDefaults:
    """What applies to a user who hasn't saved a configuration.

    Attributes:
        provider: Default provider (Gemini, matching today's deployment).
        model: Default model id. A ``vendor/model`` id runs on LiveKit Inference, next to the
            speech models, instead of on the provider's own API.
        gemini_api_key: The service's own Gemini key (``GEMINI_API_KEY``). Users who
            haven't added a key use it; empty disables that fallback.
        inference_model: LiveKit Inference model used when no key is usable at all.
    """

    provider: AiProvider = AiProvider.GEMINI
    model: str = "gemini-3.1-flash-lite"
    gemini_api_key: str = field(default="", repr=False)
    inference_model: str = "google/gemini-2.5-flash"

    @property
    def on_inference(self) -> bool:
        """Whether the default model runs on LiveKit Inference."""
        return "/" in self.model
