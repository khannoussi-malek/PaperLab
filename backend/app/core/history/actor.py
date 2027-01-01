"""Who is making the change at hand (M42.1): the person themselves, Claude through MCP, or a background job. A context
variable, so the code that saves a note or a decision doesn't pass it along."""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Literal

Actor = Literal["person", "claude", "automatic"]

_actor: ContextVar[Actor] = ContextVar("history_actor", default="person")


def current() -> Actor:
    return _actor.get()


def set_actor(who: Actor) -> None:
    """For the rest of the running task, such as one background job."""
    _actor.set(who)


@contextmanager
def acting_as(who: Actor) -> Iterator[None]:
    token = _actor.set(who)
    try:
        yield
    finally:
        _actor.reset(token)
