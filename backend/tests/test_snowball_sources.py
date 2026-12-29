"""A snowball hop's sources: OpenAlex first, Semantic Scholar only for what OpenAlex couldn't answer."""

import json
from contextlib import asynccontextmanager

import httpx
import pytest

from app.core.search.snowball_sources import SeedKeys, ask
from app.core.search.source_clients import Providers
from app.providers import openalex, semantic_scholar

pytestmark = pytest.mark.anyio

BOTH = ["backward", "forward"]
SEED = SeedKeys(doi="10.1/Seed", title="Seed")


def work(work_id):
    return {"id": f"https://openalex.org/{work_id}", "title": f"OA {work_id}"}


def openalex_answers(refs=("W2",), citing=("W3",), known=True, fail=()):
    """`fail`: "lookup", "backward" or "forward" answer 429."""

    def handle(request):
        path, params = request.url.path, request.url.params
        if path.startswith("/works/doi:"):
            assert path == "/works/doi:10.1/seed"  # OpenAlex stores DOIs in lower case
            body, part = work("W1"), "lookup"
        elif path == "/works/W1":
            body, part = {"referenced_works": [f"https://openalex.org/{r}" for r in refs]}, "backward"
        elif params["filter"].startswith("openalex_id:"):
            body, part = {"results": [work(r) for r in refs]}, "backward"
        else:
            assert params["filter"] == "cites:W1"
            body, part = {"results": [work(c) for c in citing]}, "forward"
        if part in fail:
            return httpx.Response(429)
        return httpx.Response(200, content=json.dumps(body)) if known else httpx.Response(404)

    return handle


def s2_answers(calls, status=200):
    def handle(request):
        calls.append(request.url.path.rsplit("/", 1)[-1])
        paper = {"paperId": "s2", "title": f"S2 {calls[-1]}", "externalIds": {}}
        side = "citedPaper" if calls[-1] == "references" else "citingPaper"
        return httpx.Response(status, json={"offset": 0, "data": [{side: paper}]})

    return handle


@asynccontextmanager
async def providers(oa=None, s2=None):
    clients = {}
    if oa:
        clients["openalex"] = openalex.new_client(transport=httpx.MockTransport(oa))
    if s2:
        clients["semantic_scholar"] = semantic_scholar.new_client(api_key=None, transport=httpx.MockTransport(s2))
    built = Providers(pdf=httpx.AsyncClient(), clients=clients)
    yield built
    await built.aclose()


def titles(answer):
    return {direction: [c.title for c in found] for direction, found in answer.found.items()}


async def test_openalex_answers_both_ways_and_semantic_scholar_is_not_asked():
    calls = []
    async with providers(openalex_answers(), s2_answers(calls)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"backward": ["OA W2"], "forward": ["OA W3"]}
    assert (answer.errors, calls) == ({}, [])


async def test_an_empty_reference_list_is_asked_again_but_no_citing_works_is_an_answer():
    calls = []
    async with providers(openalex_answers(refs=(), citing=()), s2_answers(calls)) as p:
        answer = await ask(p, SEED, BOTH)
    assert calls == ["references"]
    assert titles(answer) == {"backward": ["S2 references"], "forward": []}


async def test_semantic_scholar_covers_only_the_direction_openalex_failed():
    calls = []
    async with providers(openalex_answers(fail=("forward",)), s2_answers(calls)) as p:
        answer = await ask(p, SEED, BOTH)
    assert calls == ["citations"]
    assert titles(answer) == {"backward": ["OA W2"], "forward": ["S2 citations"]}
    assert answer.errors == {}  # answered in the end


async def test_a_direction_no_source_answered_is_an_error_and_the_other_is_kept():
    async with providers(openalex_answers(fail=("forward",)), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"backward": ["OA W2"]}
    assert set(answer.errors) == {"openalex_forward", "semantic_scholar_forward"}


async def test_an_empty_list_openalex_has_and_semantic_scholar_refuses_is_not_done():
    async with providers(openalex_answers(refs=()), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"forward": ["OA W3"]} and set(answer.errors) == {"semantic_scholar_backward"}


async def test_openalex_alone_reports_an_empty_reference_list_as_empty():
    async with providers(openalex_answers(refs=())) as p:
        answer = await ask(p, SEED, ["backward"])
    assert (titles(answer), answer.errors) == ({"backward": []}, {})


async def test_a_failed_lookup_falls_back_and_an_unknown_seed_is_none():
    async with providers(openalex_answers(fail=("lookup",)), s2_answers([])) as p:
        assert titles(await ask(p, SEED, ["backward"])) == {"backward": ["S2 references"]}
    async with providers(openalex_answers(known=False)) as p:
        assert await ask(p, SEED, BOTH) is None


async def test_a_known_openalex_id_needs_no_lookup():
    async with providers(openalex_answers(fail=("lookup",))) as p:
        answer = await ask(p, SeedKeys(None, "Seed", "W1"), ["forward"])
    assert titles(answer) == {"forward": ["OA W3"]}
