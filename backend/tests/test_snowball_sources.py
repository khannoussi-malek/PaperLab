"""A snowball hop asks OpenAlex and Semantic Scholar, and one of them failing or lacking a list costs nothing."""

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
    return {way: [c.title for found in by_source.values() for c in found] for way, by_source in answer.found.items()}


async def test_both_sources_are_asked_and_their_lists_kept_apart_for_the_merge():
    async with providers(openalex_answers(), s2_answers([])) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"backward": ["OA W2", "S2 references"], "forward": ["OA W3", "S2 citations"]}
    assert list(answer.found["backward"]) == ["openalex", "semantic_scholar"]  # the merge trusts the first more
    assert answer.errors == {}


async def test_semantic_scholar_refusing_is_no_error_when_openalex_answers():
    async with providers(openalex_answers(citing=()), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"backward": ["OA W2"], "forward": []}  # nobody cites it: an answer
    assert answer.errors == {}


async def test_a_direction_no_source_answered_is_an_error_and_the_other_is_kept():
    async with providers(openalex_answers(fail=("forward",)), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"backward": ["OA W2"]}
    assert set(answer.errors) == {"openalex_forward", "semantic_scholar_forward"}


async def test_no_references_on_file_while_the_other_source_failed_is_not_an_answer():
    async with providers(openalex_answers(refs=()), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, BOTH)
    assert titles(answer) == {"forward": ["OA W3"]} and set(answer.errors) == {"semantic_scholar_backward"}


async def test_no_references_on_file_anywhere_is_an_answer():
    async with providers(openalex_answers(refs=())) as p:
        answer = await ask(p, SEED, ["backward"])
    assert (titles(answer), answer.errors) == ({"backward": []}, {})


async def test_a_failed_lookup_leaves_the_other_source_and_an_unknown_seed_is_none():
    async with providers(openalex_answers(fail=("lookup",)), s2_answers([])) as p:
        assert titles(await ask(p, SEED, ["backward"])) == {"backward": ["S2 references"]}
    async with providers(openalex_answers(known=False)) as p:
        assert await ask(p, SEED, BOTH) is None


async def test_unknown_to_one_source_and_refused_by_the_other_is_an_error_not_unknown():
    async with providers(openalex_answers(known=False), s2_answers([], status=429)) as p:
        answer = await ask(p, SEED, ["forward"])
    assert (answer.found, set(answer.errors)) == ({}, {"semantic_scholar_forward"})


async def test_a_known_openalex_id_needs_no_lookup():
    async with providers(openalex_answers(fail=("lookup",))) as p:
        answer = await ask(p, SeedKeys(None, "Seed", "W1"), ["forward"])
    assert titles(answer) == {"forward": ["OA W3"]}


async def test_one_direction_unknown_keeps_the_other():
    def handle(request):
        if request.url.path.endswith("/citations"):
            return httpx.Response(404)
        return s2_answers([])(request)

    async with providers(None, handle) as p:
        answer = await ask(p, SEED, BOTH)
    assert (titles(answer), answer.errors) == ({"backward": ["S2 references"]}, {})
