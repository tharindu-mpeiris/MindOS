"""The base every use-case input and output DTO derives from."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class Dto(BaseModel):
    """Base for request and response DTOs, which double as the HTTP wire schemas.

    Python code uses snake_case; the JSON contract is camelCase. Every DTO inherits this,
    so the convention is set in exactly one place. Instances are immutable and can be built
    straight from domain objects (``Dto.model_validate(aggregate)``).
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        frozen=True,
        from_attributes=True,
        str_strip_whitespace=True,
    )
