import uuid
from collections.abc import AsyncIterator
from typing import Annotated

import httpx
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.platform import llm_connections
from app.core.search import source_clients
from app.db import get_session
from app.providers.base import LLM, Speech
from app.providers.llm import build_llm
from app.providers.speech import build_speech
from app.schemas.chat import ChatRequest
from app.schemas.checks import CheckRequest
from app.schemas.quiz import QuizAnswerRequest

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_transport() -> httpx.AsyncBaseTransport | None:
    """None: provider calls go out for real. Tests override it with an httpx.MockTransport."""
    return None


TransportDep = Annotated[httpx.AsyncBaseTransport | None, Depends(get_transport)]


def resolve_speech(transport: TransportDep) -> Speech:
    return build_speech(transport)


SpeechDep = Annotated[Speech, Depends(resolve_speech)]


async def resolve_llm(payload: ChatRequest, session: SessionDep, transport: TransportDep) -> LLM:
    """The adapter for the question's model, or the default's. Declared before the route's prepare dependency, so it
    runs before retrieval and before the stream starts: 404 model_not_found and 409 no_model are plain responses."""
    connection, model = await llm_connections.resolve(session, payload.model_id)
    return build_llm(connection, model.name, transport=transport)


LLMDep = Annotated[LLM, Depends(resolve_llm)]


async def resolve_llm_by_model_id(
    session: SessionDep, transport: TransportDep, model_id: uuid.UUID | None = None
) -> LLM:
    """Same resolution as resolve_llm, for a route with no ChatRequest body to carry model_id — note suggestions
    take no question, just an optional model to pick."""
    connection, model = await llm_connections.resolve(session, model_id)
    return build_llm(connection, model.name, transport=transport)


LLMByModelIdDep = Annotated[LLM, Depends(resolve_llm_by_model_id)]


async def resolve_check_llm(payload: CheckRequest, session: SessionDep, transport: TransportDep) -> LLM:
    """The check's model, asking about a cloud one first. Declared before the prepare dependency, so the model the
    request names is looked at before any note is read."""
    connection, model = await llm_connections.refuse_unconfirmed_remote(
        session, payload.confirm_remote, payload.model_id
    )
    return build_llm(connection, model.name, transport=transport)  # the model that was checked, not a second lookup


CheckLLMDep = Annotated[LLM, Depends(resolve_check_llm)]


async def resolve_quiz_answer_llm(payload: QuizAnswerRequest, session: SessionDep, transport: TransportDep) -> LLM:
    """The check's model for a quiz answer: resolve_check_llm's rules, typed on the answer's body (FastAPI shares one
    JSON body between dependencies only when the name and the type match)."""
    connection, model = await llm_connections.refuse_unconfirmed_remote(
        session, payload.confirm_remote, payload.model_id
    )
    return build_llm(connection, model.name, transport=transport)


QuizAnswerLLMDep = Annotated[LLM, Depends(resolve_quiz_answer_llm)]


async def get_discovery(session: SessionDep) -> AsyncIterator[source_clients.Providers]:
    """Find papers' and Similar's clients for one request (source_clients.open_providers). Tests override this with
    fakes."""
    async with source_clients.open_providers(session) as providers:
        yield providers


DiscoveryDep = Annotated[source_clients.Providers, Depends(get_discovery)]
