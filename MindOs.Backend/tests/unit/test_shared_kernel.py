"""Shared kernel: Result, mediator pipeline and envelope encryption."""

from __future__ import annotations

import base64
import os
from contextlib import asynccontextmanager
from typing import Any

import pytest
from cryptography.exceptions import InvalidTag

from mindos.shared.application import (
    Command,
    Dto,
    Handler,
    LoggingBehavior,
    Mediator,
    Query,
    SealedSecret,
    TransactionBehavior,
    ValidationBehavior,
    Validator,
    ValidatorRegistry,
)
from mindos.shared.domain import Error, Result
from mindos.shared.infrastructure.envelope_cipher import EnvelopeCipher
from tests.fakes import FakeScope


class Rename(Dto, Command[str]):
    name: str


class Peek(Dto, Query[str]):
    pass


class RenameHandler(Handler[Rename, str]):
    async def handle(self, message: Rename) -> Result[str]:
        if message.name == "boom":
            return Result.fail(Error.conflict("x.boom", "Boom."))
        return Result.ok(message.name.upper())


class PeekHandler(Handler[Peek, str]):
    async def handle(self, message: Peek) -> Result[str]:
        return Result.ok("peeked")


class NoBlankNames(Validator[Rename]):
    def validate(self, message: Rename) -> list[Error]:
        return [Error.validation("x.blank", "Blank.")] if message.name == "" else []


def build_mediator() -> tuple[Mediator[Any], FakeScope]:
    scope = FakeScope()

    @asynccontextmanager
    async def open_scope() -> Any:
        yield scope

    validators = ValidatorRegistry()
    validators.add(Rename, NoBlankNames())
    mediator: Mediator[Any] = Mediator(
        open_scope, [LoggingBehavior(), ValidationBehavior(validators), TransactionBehavior()]
    )
    mediator.register(Rename, lambda s: RenameHandler())
    mediator.register(Peek, lambda s: PeekHandler())
    return mediator, scope


def test_result_value_and_error_are_exclusive() -> None:
    ok = Result.ok(1)
    failed: Result[int] = Result.fail(Error.not_found("x", "missing"))
    assert ok.is_ok and ok.value == 1
    assert not failed.is_ok and failed.error.code == "x"
    with pytest.raises(ValueError):
        _ = failed.value
    with pytest.raises(ValueError):
        _ = ok.error


async def test_successful_command_commits() -> None:
    mediator, scope = build_mediator()
    result = await mediator.send(Rename(name="robot"))
    assert result.value == "ROBOT"
    assert (scope.unit_of_work.commits, scope.unit_of_work.rollbacks) == (1, 0)


async def test_failed_command_rolls_back() -> None:
    mediator, scope = build_mediator()
    result = await mediator.send(Rename(name="boom"))
    assert result.error.code == "x.boom"
    assert (scope.unit_of_work.commits, scope.unit_of_work.rollbacks) == (0, 1)


async def test_validator_stops_the_handler() -> None:
    mediator, scope = build_mediator()
    result = await mediator.send(Rename(name=""))
    assert result.error.code == "x.blank"
    assert scope.unit_of_work.commits == 0


async def test_queries_never_commit() -> None:
    mediator, scope = build_mediator()
    assert (await mediator.send(Peek())).value == "peeked"
    assert scope.unit_of_work.commits == 0


def test_one_handler_per_message() -> None:
    mediator, _ = build_mediator()
    with pytest.raises(ValueError):
        mediator.register(Peek, lambda s: PeekHandler())


def _key() -> str:
    return base64.b64encode(os.urandom(32)).decode()


def test_envelope_round_trip_and_rotation() -> None:
    old_key = _key()
    old = EnvelopeCipher(old_key, "k1")
    sealed = old.seal("sk-ant-secret-value")
    assert b"sk-ant" not in sealed.ciphertext

    rotated = EnvelopeCipher(_key(), "k2", retired_keys={"k1": old_key})
    assert rotated.open(sealed) == "sk-ant-secret-value"
    assert rotated.seal("x").key_id == "k2"


def test_envelope_detects_tampering() -> None:
    cipher = EnvelopeCipher(_key(), "k1")
    sealed = cipher.seal("secret")
    tampered = SealedSecret(sealed.ciphertext[:-1] + bytes([sealed.ciphertext[-1] ^ 1]), "k1")
    with pytest.raises(InvalidTag):
        cipher.open(tampered)


def test_envelope_rejects_short_master_key() -> None:
    with pytest.raises(ValueError):
        EnvelopeCipher(base64.b64encode(b"short").decode(), "k1")
