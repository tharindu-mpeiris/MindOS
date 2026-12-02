"""The AI settings module's public surface. Other modules import only from here.

The voice module sends :class:`ResolveModelBinding` through the mediator and matches on the
returned binding. It never sees repositories, keys at rest or catalogs.
"""

from mindos.modules.ai_settings.application.features.resolve_model_binding.query import (
    ResolveModelBinding,
)
from mindos.modules.ai_settings.domain.model_binding import (
    AnthropicBinding,
    GeminiBinding,
    InferenceFallback,
    ModelBinding,
)

__all__ = [
    "AnthropicBinding",
    "GeminiBinding",
    "InferenceFallback",
    "ModelBinding",
    "ResolveModelBinding",
]
