import json
import uuid

import pytest
from pdf_papers import TWO_LINE_QUOTE, chunked_paper
from sqlalchemy import select

from app.core.chat import claims, quotes, retrieval
from app.core.chat.retrieval import RetrievedChunk
from app.core.notes import ai_notes, notes
from app.domain.errors import InvalidInput, NotFound
from app.models import Chunk, LLMOutput, Paper, PaperStatus
from app.providers.base import LLMError, LLMUnavailable, ModelNotPulled

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

ABSTRACT = "We study how large language models homogenize creative writing. Outputs were 23% less diverse."


class Scripted:
    model, connection_name = "fake:scripted", "Test"

    def __init__(self, *replies):
        self.replies, self.prompts = list(replies), []

    async def stream(self, system, prompt):
        self.prompts.append(prompt)
        yield self.replies.pop(0)


def reply(verdict="supported", passage=None, quote="", reason="It says so."):
    return json.dumps({"verdict": verdict, "passage": passage, "quote": quote, "reason": reason})


@pytest.fixture(autouse=True)
def search_with_the_test_embedder(embedder, monkeypatch):
    async def query_embedder(session, given=None):
        return embedder

    monkeypatch.setattr(retrieval, "query_embedder", query_embedder)


async def bare_paper(session, **fields):
    paper = Paper(title="Bare", file_path="x.pdf", status=PaperStatus.READY, **fields)
    session.add(paper)
    await session.flush()
    return paper


async def test_full_text_verdict_with_a_kept_quote_and_its_provenance_row(session, tmp_path):
    paper, chunks, _ = await chunked_paper(session, tmp_path)
    llm = Scripted(reply(passage=1, quote=TWO_LINE_QUOTE))
    # the quote is in the second paragraph's chunk; point at whichever passage number holds it
    text_of = {c.id: c.text for c in chunks}
    check = await claims.verify_claim(
        session, "Models cite their passages.", claims.ClaimTarget(paper_id=paper.id), llm=llm
    )

    assert check.verdict == "supported" and check.evidence_level == "full_text" and check.confidence == "high"
    assert quotes.fold(TWO_LINE_QUOTE) in quotes.fold(text_of[check.quote_chunk_id])
    assert check.quote == TWO_LINE_QUOTE and check.quote_page == 1 and check.quote_section == "1 Introduction"
    assert {p["chunk_id"] for p in check.passages} == {c.id for c in chunks}
    assert "(page 1, section 1 Introduction)" in llm.prompts[0] and "[6]" not in llm.prompts[0]
    row = await session.get(LLMOutput, check.output_id)
    assert (row.kind, row.paper_id, row.model, row.prompt_version) == ("claim_check", paper.id, "fake:scripted", 3)
    assert row.source_chunks == [p["chunk_id"] for p in check.passages]
    assert json.loads(row.content)["verdict"] == "supported"


async def test_a_quote_naming_the_wrong_passage_is_kept_and_the_passage_corrected(session, tmp_path):
    paper, chunks, _ = await chunked_paper(session, tmp_path)
    holder = next(c for c in chunks if quotes.fold(TWO_LINE_QUOTE) in quotes.fold(c.text))
    other = next(c for c in chunks if c.id != holder.id)

    async def shown_number(chunk):
        probe = await claims.verify_claim(
            session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("not_addressed"))
        )
        return [p["chunk_id"] for p in probe.passages].index(chunk.id) + 1

    wrong = await shown_number(other)
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply(passage=wrong, quote=TWO_LINE_QUOTE))
    )
    # passages come back in distance order, which the random vectors may reshuffle between calls: assert on the chunk
    assert check.quote == TWO_LINE_QUOTE and check.quote_chunk_id == holder.id and check.confidence == "high"


async def test_an_out_of_range_passage_number_still_finds_the_quote(session, tmp_path):
    paper, chunks, _ = await chunked_paper(session, tmp_path)
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply(passage=99, quote=TWO_LINE_QUOTE))
    )
    assert check.quote == TWO_LINE_QUOTE and check.confidence == "high"


async def test_an_invented_quote_is_dropped_and_the_check_is_low(session, tmp_path):
    paper, _, _ = await chunked_paper(session, tmp_path)
    check = await claims.verify_claim(
        session,
        "c",
        claims.ClaimTarget(paper_id=paper.id),
        llm=Scripted(reply(quote="a sentence the paper never wrote")),
    )
    assert check.verdict == "supported" and check.quote is None and check.quote_chunk_id is None
    assert check.confidence == "low"


async def test_supported_with_no_quote_is_low_but_not_addressed_with_none_is_high(session, tmp_path):
    paper, _, _ = await chunked_paper(session, tmp_path)
    supported = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("supported"))
    )
    silent = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("not_addressed"))
    )
    assert (supported.confidence, silent.confidence) == ("low", "high")


async def test_abstract_only_uses_the_abstract_as_the_one_passage(session):
    paper = await bare_paper(session, abstract=ABSTRACT)
    llm = Scripted(reply(passage=1, quote="Outputs were 23% less diverse"))
    check = await claims.verify_claim(
        session, "LLMs make writing less diverse.", claims.ClaimTarget(paper_id=paper.id), llm=llm
    )
    assert check.evidence_level == "abstract_only" and check.quote == "Outputs were 23% less diverse"
    assert check.passages == [{"chunk_id": None, "page": None, "section": None}] and check.quote_page is None
    assert check.confidence == "high" and "[1] (abstract)" in llm.prompts[0]
    assert (await session.get(LLMOutput, check.output_id)).source_chunks == []


async def test_metadata_only_cannot_verify_without_asking_the_model_or_writing_a_row(session):
    paper = await bare_paper(session)
    llm = Scripted()
    check = await claims.verify_claim(session, "c", claims.ClaimTarget(paper_id=paper.id), llm=llm)
    assert (check.verdict, check.reason, check.evidence_level) == ("cannot_verify", "no_text", "metadata_only")
    assert llm.prompts == [] and check.output_id is None
    assert await session.scalar(select(LLMOutput).where(LLMOutput.paper_id == paper.id)) is None


async def test_doi_lookup_ignores_case_and_a_missing_doi_is_not_in_the_library(session):
    paper = await bare_paper(session, abstract=ABSTRACT, doi="10.1234/claims-abc")
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(doi=" 10.1234/CLAIMS-ABC "), llm=Scripted(reply("not_addressed"))
    )
    assert check.paper_id == paper.id
    with pytest.raises(NotFound, match="paper_not_in_library") as missing:
        await claims.verify_claim(session, "c", claims.ClaimTarget(doi="10.1234/nope"), llm=Scripted())
    assert missing.value.details["doi"] == "10.1234/nope"


@pytest.mark.parametrize("scope", [{}, {"paper_id": "x", "doi": "10.1/x"}])
async def test_both_or_neither_of_paper_and_doi_is_claim_scope(session, scope):
    with pytest.raises(InvalidInput) as raised:
        await claims.verify_claim(session, "c", claims.ClaimTarget(**scope), llm=Scripted())
    assert str(raised.value) == "claim_scope"


async def test_two_invalid_replies_cannot_verify_with_model_error_and_a_row_saying_so(session):
    paper = await bare_paper(session, abstract=ABSTRACT)
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted("nope", "still nope")
    )
    assert (check.verdict, check.reason) == ("cannot_verify", "model_error")
    assert json.loads((await session.get(LLMOutput, check.output_id)).content)["reason"] == "model_error"


async def test_every_returned_quote_is_a_fold_substring_of_a_returned_passage(session, tmp_path):
    paper, chunks, _ = await chunked_paper(session, tmp_path)
    texts = {c.id: c.text for c in chunks}
    attempts = [TWO_LINE_QUOTE, "the reader can check every claim", "Highlights are the anchor", "two words",
                "x" * 400, "an invented quote of several words", TWO_LINE_QUOTE.upper(), ""]
    for attempt in attempts:
        for passage in (None, 1, 2, 7):
            check = await claims.verify_claim(
                session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply(passage=passage, quote=attempt))
            )
            if check.quote is not None:
                kept = notes.fold(check.quote).replace("- ", "-")
                own = quotes.fold(texts[check.quote_chunk_id])
                before = quotes.fold(" ".join(c.text for c in chunks if c.id != check.quote_chunk_id))
                assert kept in own or (kept in f"{before} {own}" and kept not in before), (
                    "a kept quote is a fold-substring of its passage, or of its lead + passage while overlapping it"
                )
                assert len(check.quote.split()) >= 3 and len(check.quote) <= 300
            else:
                assert check.confidence == "low" or attempt == ""


def test_check_quotes_applies_the_shared_rules():
    kept, dropped = quotes.check_quotes(
        ["cost- effective care for", "two words", "never in there at all", "x y z"],
        ["Cost-effective care for all", "x y z"], 5,
    )
    assert kept == [("cost- effective care for", 0), ("x y z", 1)] and dropped
    assert quotes.check_quotes(["a b c", "b c d"], ["a b c d"], 1) == ([("a b c", 0)], False)


async def saved(session, paper_id, note_id):
    return next(n for n in await notes.list_notes_for_paper(session, paper_id) if n.id == note_id)


async def test_save_on_full_text_writes_an_anchored_ai_note_on_the_check_row(session, tmp_path):
    paper, _, _ = await chunked_paper(session, tmp_path)
    llm = Scripted(reply(passage=1, quote=TWO_LINE_QUOTE, reason="It cites them."))
    check = await claims.verify_claim(
        session, "Models cite.", claims.ClaimTarget(paper_id=paper.id), llm=llm, save=True
    )
    note = await saved(session, paper.id, check.note_id)
    assert (note.provenance, note.source_id, note.paper_ids) == ("llm", check.output_id, [paper.id])
    assert note.body == "Claim: Models cite.\nVerdict: Supported. It cites them."
    assert len(note.anchors) == 1 and note.anchors[0].page == check.quote_page


async def test_save_on_abstract_only_or_an_unlocatable_quote_is_an_unanchored_note(session, tmp_path):
    paper = await bare_paper(session, abstract=ABSTRACT)
    llm = Scripted(reply("partially_supported", passage=1, quote="Outputs were 23% less diverse"))
    check = await claims.verify_claim(session, "c", claims.ClaimTarget(paper_id=paper.id), llm=llm, save=True)
    note = await saved(session, paper.id, check.note_id)
    assert note.anchors == [] and note.paper_ids == [paper.id] and note.body.startswith("Claim: c\nVerdict: Partly")
    full, _, _ = await chunked_paper(session, tmp_path)
    note = await ai_notes.create_ai_note(session, full.id, "b", check.output_id, quoted_text="no such words in it")
    assert note.anchors == []


async def test_cannot_verify_and_unsaved_checks_write_no_note(session):
    paper = await bare_paper(session, abstract=ABSTRACT)
    bad = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted("x", "y"), save=True
    )
    kept = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("not_addressed"))
    )
    assert (bad.verdict, bad.note_id, kept.note_id) == ("cannot_verify", None, None)


async def test_an_ingesting_paper_without_an_abstract_is_not_ready_and_a_failed_one_is_no_text(session):
    llm = Scripted()
    ingesting = await bare_paper(session)
    ingesting.status = PaperStatus.EMBEDDING
    check = await claims.verify_claim(session, "c", claims.ClaimTarget(paper_id=ingesting.id), llm=llm)
    assert (check.verdict, check.reason, check.paper_status) == ("cannot_verify", "not_ready", "embedding")
    failed = await bare_paper(session)
    failed.status = PaperStatus.FAILED
    check = await claims.verify_claim(session, "c", claims.ClaimTarget(paper_id=failed.id), llm=llm)
    assert (check.reason, check.paper_status) == ("no_text", None) and llm.prompts == []


async def test_an_ingesting_paper_with_an_abstract_is_checked_on_the_abstract(session):
    paper = await bare_paper(session, abstract=ABSTRACT)
    paper.status = PaperStatus.CHUNKING
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("not_addressed"))
    )
    assert check.evidence_level == "abstract_only" and check.paper_status is None


async def test_doi_lookup_accepts_a_url_and_a_bracketed_doi(session):
    paper = await bare_paper(session, abstract=ABSTRACT, doi="10.1016/0140-6736(93)00000-x")
    for given in ("https://doi.org/10.1016/0140-6736(93)00000-X.", "doi:10.1016/0140-6736(93)00000-X"):
        check = await claims.verify_claim(
            session, "c", claims.ClaimTarget(doi=given), llm=Scripted(reply("not_addressed"))
        )
        assert check.paper_id == paper.id


async def test_a_blank_claim_is_empty_claim(session):
    with pytest.raises(InvalidInput) as raised:
        await claims.verify_claim(session, "  ", claims.ClaimTarget(paper_id=uuid.uuid4()), llm=Scripted())
    assert str(raised.value) == "empty_claim"


async def split_sentence_paper(session, first_tail, second_text):
    paper = await bare_paper(session)
    first = Chunk(paper_id=paper.id, ordinal=0, page=14, bbox=[[0, 0, 1, 1]],
                  text=f"Table 9 summarizes it. {first_tail}", embed_model="test", strategy_ver=1)
    second = Chunk(paper_id=paper.id, ordinal=1, page=15, bbox=[[0, 0, 1, 1]], text=second_text,
                   embed_model="test", strategy_ver=1)
    session.add_all([first, second])
    await session.flush()
    return paper, second


def only(chunk):
    async def retrieve(session, query, paper_ids=None, k=None, **kwargs):
        return [RetrievedChunk(id=chunk.id, paper_id=chunk.paper_id, page=chunk.page, section=None,
                               bbox=[(0, 0, 1, 1)], text=chunk.text)]
    return retrieve


async def test_a_passage_starting_mid_sentence_shows_the_sentence_start_from_the_previous_page(session, monkeypatch):
    paper, second = await split_sentence_paper(
        session,
        "On average, we find that none of",
        "the LLMs produce assessments that correlate positively with experts.",
    )
    monkeypatch.setattr(retrieval, "retrieve", only(second))
    llm = Scripted(reply("supported", 1, "the LLMs produce assessments that correlate positively"))
    claim = "No LLM judge correlated positively with experts."
    check = await claims.verify_claim(session, claim, claims.ClaimTarget(paper_id=paper.id), llm=llm)
    assert "On average, we find that none of" in llm.prompts[0]
    assert llm.prompts[0].index("none of") < llm.prompts[0].index("the LLMs produce")
    assert check.quote == "the LLMs produce assessments that correlate positively"  # still a quote from its own passage


async def test_a_passage_starting_a_sentence_gets_no_context(session, monkeypatch):
    paper, second = await split_sentence_paper(
        session, "This sentence ends here.", "The LLMs produce assessments today."
    )
    monkeypatch.setattr(retrieval, "retrieve", only(second))
    llm = Scripted(reply("not_addressed"))
    await claims.verify_claim(
        session, "No LLM judge correlated positively.", claims.ClaimTarget(paper_id=paper.id), llm=llm
    )
    assert "This sentence ends here" not in llm.prompts[0]


async def test_a_previous_chunk_that_ends_cleanly_adds_no_context(session, monkeypatch):
    paper, second = await split_sentence_paper(session, "It ends cleanly.", "and then a lower-case start follows here.")
    monkeypatch.setattr(retrieval, "retrieve", only(second))
    llm = Scripted(reply("not_addressed"))
    await claims.verify_claim(session, "Something holds here.", claims.ClaimTarget(paper_id=paper.id), llm=llm)
    assert "It ends cleanly" not in llm.prompts[0]


LEAD_P2 = (
    "Intro sentence here. In the standard definition, effective is often substituted with the terms useful, valuable,"
)
LEAD_P3 = "adaptive, fitting, or appropriate (Abraham, 2018). More text follows here."
SPANNING = "effective is often substituted with the terms useful, valuable, adaptive, fitting, or appropriate"


async def test_a_quote_running_from_the_lead_into_its_passage_is_kept(session, monkeypatch):
    paper, last = await chunks_on_pages(session, (2, LEAD_P2), (3, LEAD_P3))
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("supported", 1, SPANNING))
    )
    assert check.quote == SPANNING and check.quote_page == 3 and check.confidence == "high"
    assert (check.quote_page_start, check.quote_page) == (2, 3)


async def test_a_quote_inside_its_passage_has_no_start_page(session, monkeypatch):
    paper, last = await chunks_on_pages(session, (2, LEAD_P2), (3, LEAD_P3))
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    quote = "adaptive, fitting, or appropriate (Abraham, 2018)"
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("supported", 1, quote))
    )
    assert check.quote == quote and check.quote_page_start is None


async def test_a_spanning_quote_with_its_lead_on_the_same_page_has_no_start_page(session, monkeypatch):
    paper, last = await chunks_on_pages(session, (3, LEAD_P2), (3, LEAD_P3))
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("supported", 1, SPANNING))
    )
    assert check.quote == SPANNING and check.quote_page == 3 and check.quote_page_start is None


async def test_a_quote_wholly_inside_the_lead_is_still_dropped(session, monkeypatch):
    paper, last = await chunks_on_pages(session, (2, LEAD_P2), (3, LEAD_P3))
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    quote = "effective is often substituted with the terms useful, valuable"
    check = await claims.verify_claim(
        session, "c", claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("supported", 1, quote))
    )
    assert check.quote is None and check.confidence == "low"


async def test_saving_a_spanning_quote_writes_the_note(session, monkeypatch):
    paper, last = await chunks_on_pages(session, (2, LEAD_P2), (3, LEAD_P3))
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    llm = Scripted(reply("supported", 1, SPANNING, reason="Defined."))
    check = await claims.verify_claim(session, "c", claims.ClaimTarget(paper_id=paper.id), llm=llm, save=True)
    note = await saved(session, paper.id, check.note_id)
    assert note.body == "Claim: c\nVerdict: Supported. Defined."
    assert note.anchors == []


async def chunks_on_pages(session, *pages_and_texts):
    paper = await bare_paper(session)
    made = [
        Chunk(paper_id=paper.id, ordinal=i, page=page, bbox=[[0, 0, 1, 1]], text=text, embed_model="test",
              strategy_ver=1)
        for i, (page, text) in enumerate(pages_and_texts)
    ]
    session.add_all(made)
    await session.flush()
    return paper, made[-1]


async def test_a_sidebar_between_the_halves_does_not_hide_the_sentence_start(session, monkeypatch):
    paper, last = await chunks_on_pages(
        session,
        (14, "Table 9 summarizes it. On average, we find that none of"),
        (15, "Sidebar quote one is here."),
        (15, "It was always very simple."),
        (15, "the LLMs produce assessments that correlate positively with experts."),
    )
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    llm = Scripted(reply("not_addressed"))
    await claims.verify_claim(
        session, "No LLM judge correlated positively.", claims.ClaimTarget(paper_id=paper.id), llm=llm
    )
    assert "On average, we find that none of" in llm.prompts[0]
    assert llm.prompts[0].index("none of") < llm.prompts[0].index("the LLMs produce")


async def test_a_dangling_chunk_just_before_wins_over_the_previous_page(session, monkeypatch):
    paper, last = await chunks_on_pages(
        session,
        (14, "Table 9 summarizes it. On average, we find that none of"),
        (15, "Intro done. Results show that most of the models fail and then the"),
        (15, "models produce assessments that correlate positively with experts."),
    )
    monkeypatch.setattr(retrieval, "retrieve", only(last))
    llm = Scripted(reply("not_addressed"))
    await claims.verify_claim(
        session, "No LLM judge correlated positively.", claims.ClaimTarget(paper_id=paper.id), llm=llm
    )
    assert "Results show that most of the models fail and then the" in llm.prompts[0]
    assert "On average, we find" not in llm.prompts[0]


def test_the_prompt_explains_the_page_break_marker_and_the_cite_scope_marks():
    assert claims.CLAIM_PROMPT_VERSION == 3
    assert "continues a sentence that began" in claims.SYSTEM_PROMPT
    assert "[this paper]" in claims.SYSTEM_PROMPT and "[other source]" in claims.SYSTEM_PROMPT


def spy(calls):
    async def retrieve(session, query, paper_ids=None, k=None, **kwargs):
        calls.append((query, kwargs.get("words")))
        return []
    return retrieve


async def test_a_claim_with_figures_also_ranks_by_words_and_marks_never_reach_the_search(session, monkeypatch):
    paper = await bare_paper(session, abstract="An abstract.")
    session.add(Chunk(paper_id=paper.id, ordinal=0, page=1, bbox=[[0, 0, 1, 1]], text="x", embed_model="test",
                      strategy_ver=1))
    await session.flush()
    calls = []
    monkeypatch.setattr(retrieval, "retrieve", spy(calls))
    for claim in ("Top-1 rose from 28.95 to 65.32 [this paper].", "Dense [other source] retrieval helps [this paper]."):
        await claims.verify_claim(
            session, claim, claims.ClaimTarget(paper_id=paper.id), llm=Scripted(reply("not_addressed"))
        )
    assert calls == [("Top-1 rose from 28.95 to 65.32.", True), ("Dense retrieval helps.", None)]


class _Flaky:
    """Fails `failures` times, then answers; `last_model` as an OpenAI-compatible router reports it."""

    model = "auto/chat"
    connection_name = "router"

    def __init__(self, failures, error, reply='{"verdict":"not_supported","reason":"r","quote":""}'):
        self.failures, self.error, self.reply, self.calls = failures, error, reply, 0
        self.last_model = None

    async def stream(self, system, prompt):
        self.calls += 1
        if self.calls <= self.failures:
            raise self.error
        self.last_model = "provider/real-model-7"
        yield self.reply


@pytest.fixture
def waits(monkeypatch):
    seen = []

    async def record(seconds):
        seen.append(seconds)

    monkeypatch.setattr(claims, "sleep", record)
    return seen


@pytest.mark.parametrize(
    "error",
    [LLMError("router returned 503: busy"), LLMError("router returned 429: slow down"),
     LLMError("router request failed: read timeout"), LLMUnavailable("Can't reach router")],
)
async def test_a_passing_model_failure_is_retried_with_backoff(error, waits):
    llm = _Flaky(2, error)
    reply = await claims._ask_with_retry(llm, "s", "p", claims._Reply)
    assert reply.verdict == "not_supported" and llm.calls == 3
    assert waits == list(claims.RETRY_WAITS[:2])


@pytest.mark.parametrize(
    "error", [LLMUnavailable("Key rejected by router"), LLMUnavailable("Model x isn't available on router"),
              LLMError("router returned 400: bad request"), ModelNotPulled("not pulled")],
)
async def test_a_failure_a_retry_cannot_fix_is_raised_at_once(error, waits):
    llm = _Flaky(9, error)
    with pytest.raises(type(error)):
        await claims._ask_with_retry(llm, "s", "p", claims._Reply)
    assert llm.calls == 1 and waits == []


async def test_a_failure_that_never_clears_raises_after_the_last_wait(waits):
    llm = _Flaky(99, LLMError("router returned 503: busy"))
    with pytest.raises(LLMError):
        await claims._ask_with_retry(llm, "s", "p", claims._Reply)
    assert llm.calls == len(claims.RETRY_WAITS) + 1 and waits == list(claims.RETRY_WAITS)


def test_the_model_that_answered_is_what_the_router_named():
    llm = _Flaky(0, None)
    assert claims._answered_by(llm) == "auto/chat"
    llm.last_model = "provider/real-model-7"
    assert claims._answered_by(llm) == "provider/real-model-7"


async def test_a_cited_page_is_searched_first_and_mapped_through_the_journals_first_page(session, monkeypatch):
    """\\citet[p.~4]{kumar2025human}: the checker quoted p. 9 instead of the cited p. 4 (2026-12-18). A journal page
    (7347 in an article on pp. 7345-7373) is PDF page 3."""
    paper, _ = await chunks_on_pages(session, (1, "Intro."), (3, "Prior studies used AUT and RAT."), (9, "Later text."))
    seen: list = []

    async def retrieve(session, query, paper_ids=None, k=None, chunk_ids=None, **kwargs):
        seen.append(chunk_ids)
        by_page = select(Chunk).where(Chunk.paper_id == paper.id).order_by(Chunk.page.desc())
        rows = [c for c in (await session.scalars(by_page)).all() if chunk_ids is None or c.id in chunk_ids]
        return [
            RetrievedChunk(id=c.id, paper_id=c.paper_id, page=c.page, section=None, bbox=[(0, 0, 1, 1)], text=c.text)
            for c in rows
        ]

    monkeypatch.setattr(retrieval, "retrieve", retrieve)
    paper.pages = "7345--7373"
    await session.flush()
    target = claims.ClaimTarget(paper_id=paper.id, pages=(7347, 7347))
    llm = Scripted(reply("supported", 1, ""))
    check = await claims.verify_claim(session, "Prior studies used AUT and RAT.", target, llm=llm)
    assert [p["page"] for p in check.passages] == [3, 9, 1]  # the cited page first, then the usual order
    assert seen[0] is not None and len(seen) == 2

    seen.clear()
    beyond = claims.ClaimTarget(paper_id=paper.id, pages=(500, 500))  # past the PDF: the usual search only
    paper.page_count = 10
    await session.flush()
    await claims.verify_claim(session, "c", beyond, llm=Scripted(reply("supported", 1, "")))
    assert seen == [None]
