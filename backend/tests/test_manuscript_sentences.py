from pathlib import Path

import pytest

from app.core.manuscripts import manuscript_sentences
from app.core.manuscripts.manuscript_sentences import cite_spans, claim_hash, in_range, split_sentences, to_plain

TEX = (Path(__file__).parent / "fixtures" / "review_sample.tex").read_text()


def _span(raw: str) -> tuple[int, int]:
    i = TEX.index(raw)
    return i, i + len(raw)


def test_fixture_sentences_and_offsets():
    sents = split_sentences(TEX)
    want = [
        ("We study retrieval for long papers and report gains.", ()),
        ("Smith et al. (2020) show that dense retrieval beats keyword search \\citep{smith2020}.", ("smith2020",)),
        ("Fig.~3 shows the main effect of chunk size on recall \\citep{a,b}.", ("a", "b")),
        ("The gap is significant when p < 0.05.", ()),
        ("Another claim holds e.g.\\ this one \\citet{lee19}.", ("lee19",)),
        ("This sentence spans\ntwo lines and is cited \\citep{span}.", ("span",)),
        ("First item says something quite useful here", ()),
        ("Second item is also a full sentence \\citep{item2}.", ("item2",)),
        ("A paragraph ends at the blank line without any period", ()),
        ("Dr. Jones reports 100\\% accuracy at 0.95 confidence level.", ()),
    ]
    assert [(s.start, s.end, s.keys) for s in sents] == [(*_span(r), k) for r, k in want]
    assert all(s.raw == TEX[s.start : s.end] for s in sents)


def test_hash_ignores_reflow_but_not_case_or_key():
    assert claim_hash("a  b\nc ") == claim_hash("a b c")
    assert claim_hash("A b") != claim_hash("a b")
    assert claim_hash("x \\citep{a}.") != claim_hash("x \\citep{b}.")
    s = next(s for s in split_sentences(TEX) if s.raw.startswith("This sentence spans"))
    assert s.norm == "This sentence spans two lines and is cited \\citep{span}." and s.hash == claim_hash(s.raw)


def test_comment_cites_ignored_and_cite_spans():
    assert "ghost" not in [k for s in split_sentences(TEX) for k in s.keys]
    spans = cite_spans(TEX)
    assert all(k != "ghost" for k, _ in spans)
    assert ("b", TEX[: TEX.index("\\citep{a,b}")].count("\n") + 1) in spans
    assert cite_spans("x\n\\citep{a,\n b}") == [("a", 2), ("b", 2)]


def test_short_and_skipped_pieces_are_not_sentences():
    raws = [s.raw for s in split_sentences(TEX)]
    assert not any("Short one" in r or "caption" in r or "mc^2" in r or "Introduction" in r for r in raws)
    assert split_sentences("One two three.") == []


def test_in_range_overlap_and_cursor():
    sents = split_sentences(TEX)
    i = TEX.index("two lines")
    assert [s.raw[:9] for s in in_range(sents, i, i + 3)] == ["This sent"]
    j = TEX.index("Fig.~3")
    k = TEX.index("Another claim")
    assert len(in_range(sents, j + 5, k + 5)) == 3
    assert len(in_range(sents, i, i)) == 1
    assert in_range(sents, 0, 0) == []


def test_to_plain():
    raw = "As \\emph{shown} in Fig.~3 with $x$ \\citep{a} we gain 5\\% more."
    assert to_plain(raw) == "As shown in Fig. 3 with x we gain 5% more."


def _one(text: str):
    sents = split_sentences(text)
    assert [(s.start, s.end) for s in sents] == [(0, len(text))]
    return sents[0]


def test_display_math_stays_inside_the_sentence():
    tail = " where L is the cross-entropy loss \\citep{a}."
    for body in ("\\begin{equation} L = \\sum x. \\end{equation}", "\\[ L = \\sum x. \\]", "$$ L = \\sum x. $$"):
        s = _one("The loss is given by " + body + tail)
        assert s.keys == ("a",)
        assert s.plain == "The loss is given by [math] where L is the cross-entropy loss."


def test_floats_still_end_the_sentence():
    text = "The results are listed below\n\\begin{table}\nx\n\\end{table}\nand then we go on and on."
    assert [s.raw for s in split_sentences(text)] == [
        "The results are listed below",
        "and then we go on and on.",
    ]


def test_inline_math_period_and_initialisms():
    _one("We set $a. b = 2$ in all runs of the model.")
    _one("We set \\(a. b = 2\\) in all runs of the model.")
    _one("Data from the U.S. census were used in the analysis.")
    assert [
        s.raw for s in split_sentences("We used i.i.d. samples throughout.\n\nThen we left for the U.S.\n\nDone.")
    ] == [
        "We used i.i.d. samples throughout.",
        "Then we left for the U.S.",
    ]


def test_emph_at_sentence_end_and_range_boundary():
    s = _one("Our estimator is \\emph{robust}.")
    assert s.plain == "Our estimator is robust."
    text = "First sentence is right here. Second sentence is right there."
    sents = split_sentences(text)
    assert [x.raw[:5] for x in in_range(sents, sents[0].end, sents[0].end)] == ["First"]


def test_one_long_paragraph_splits_in_linear_time():
    import time

    text = "This is a sentence about retrieval and long papers. " * 4000  # ~200 KB, no blank line
    t0 = time.perf_counter()
    assert len(split_sentences(text)) == 4000
    assert time.perf_counter() - t0 < 2


def test_crlf_text_gives_the_same_sentences_once_normalised():
    from app.core.manuscripts.manuscript_sentences import normalize_newlines

    crlf = TEX.replace("\n", "\r\n")
    assert [(s.start, s.end, s.hash) for s in split_sentences(normalize_newlines(crlf))] == [
        (s.start, s.end, s.hash) for s in split_sentences(TEX)
    ]
    assert normalize_newlines("a\rb\r\nc") == "a\nb\nc"


def test_split_sentences_is_the_span_list_after_the_plain_word_filter():
    text = (
        "First sentence here.\n\nA short one. The a~b~c~d~e case stays. \\cite{x} tiny.\n"
        "A longer sentence with $x+y$ and \\textbf{bold} words in it.\n"
    )
    spans = manuscript_sentences.sentence_spans(text)
    expected = [raw for _, _, raw in spans if len(manuscript_sentences.to_plain(raw).split()) >= 4]
    assert [s.raw for s in manuscript_sentences.split_sentences(text)] == expected
    assert expected and len(spans) > len(expected)  # the filter really drops some


def test_scoped_plain_marks_this_papers_cite_and_the_others():
    raw = r"Dense retrievers~\cite{dpr} beat BM25 on NQ \citep[p.~3]{liu, other}, while SPLADE\cite{splade} helps."
    scoped = manuscript_sentences.scoped_plain
    assert scoped(raw, "liu") == (
        "Dense retrievers [other source] beat BM25 on NQ [this paper], while SPLADE [other source] helps."
    )
    assert scoped(raw, "dpr").startswith("Dense retrievers [this paper] beat BM25")


def test_points_inside_finds_own_section_table_and_figure_refs():
    inside = manuscript_sentences.points_inside
    assert inside(r"As Section~\ref{sec:results} shows, fused search wins on every file.")
    assert inside(r"Fused search wins (\cref{tab:main}) and \autoref{fig:x} plots it.")
    assert inside(r"See \vref{tab:a} and \Autoref{fig:b} for the numbers.")
    assert not inside(r"See \href{https://x.org}{the site} for the data.")
    assert not inside(r"Fused search wins on every file we tried.")


def test_to_plain_drops_every_reference_command():
    plain = to_plain(r"Fused search wins~\cref{tab:main}, \vref{x} and \Autoref{y} show it.")
    assert "ref" not in plain and "<" not in plain


@pytest.mark.parametrize(
    ("raw", "key", "pages"),
    [
        (
            r"participants solved 52.4\% \citep[p.~1975--1976]{olteteanu2018computationally}.",
            "olteteanu2018computationally",
            (1975, 1976),
        ),
        (r"\citet[p.~4]{kumar2025human} used AUT and RAT.", "kumar2025human", (4, 4)),
        (r"As shown \citep[see][pp.\ 12–14]{a, b}.", "b", (12, 14)),
        (r"As shown \citep[see][pp.\ 12–14]{a, b}.", "c", None),
        (r"Plain \citep{a}.", "a", None),
        (r"Chapter \citep[chap.~3]{a}.", "a", None),
        (r"Two \citep[p.~3]{a} and \citep[p.~9]{a}.", "a", (3, 3)),
    ],
)
def test_cited_pages_reads_the_page_locator_of_this_key(raw, key, pages):
    from app.core.manuscripts.manuscript_sentences import cited_pages

    assert cited_pages(raw, key) == pages
