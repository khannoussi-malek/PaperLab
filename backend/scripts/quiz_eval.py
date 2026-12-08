"""The Quiz me eval (M80 spec §9): ask and answer real quiz rounds through a running PaperLab, then summarise the
owner's judgements.

    uv run python scripts/quiz_eval.py run SHEET.json OUT.json [--api http://localhost:8000] [--model-id ID]
    uv run python scripts/quiz_eval.py summarise JUDGED.json REPORT.md

SHEET: {"papers": [{"paper_id": "...", "sections": [{"chunk_id": "...", "answers": ["good", "partial"]}]}]}. Each
section gets one round per answer, in order; every answer after the first is the deliberately partial one. `run` writes
every question, answer and kept check line, with empty judging fields (answerable, no_answer_inside, deeper) the owner
fills in. `summarise` turns the judged file into the report. Running it calls a real model: owner's yes first.
"""

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path

import httpx

QUESTION_TARGET = 14  # of 18: answerable, no answer inside, and deeper than the round before
QUOTE_TARGET = 0.8
PARTIAL_TARGET = (5, 6)  # share of partial answers with at least one Missed line (3 papers x 3 sections = 9 partials)


@dataclass(frozen=True)
class Totals:
    questions: int
    questions_pass: int
    quotes_kept: int
    quoted_or_dropped: int
    partials: int
    partials_with_missed: int


def _passes(row: dict) -> bool:
    """`deeper` is judged only on a section's later rounds; on the first it stays null and counts as met."""
    return bool(row.get("answerable") and row.get("no_answer_inside") and row.get("deeper") is not False)


def totals(rows: list[dict]) -> Totals:
    """Pure: the counts the targets are judged on."""
    partial = [row for row in rows if row.get("partial")]
    return Totals(
        questions=len(rows),
        questions_pass=sum(_passes(row) for row in rows),
        quotes_kept=sum(row.get("quotes_kept", 0) for row in rows),
        quoted_or_dropped=sum(row.get("quotes_kept", 0) + row.get("dropped", 0) for row in rows),
        partials=len(partial),
        partials_with_missed=sum(bool(row.get("missed_lines")) for row in partial),
    )


def _mark(value: bool | None) -> str:
    return {True: "yes", False: "no", None: "–"}[value]


def _met(ok: bool) -> str:
    return "met" if ok else "**not met**"


def summarise(rows: list[dict]) -> str:
    """Pure: the markdown report, one line per round, then the totals against the targets."""
    lines = [
        "| # | Step | Question | Answerable | No answer inside | Deeper | Quoted lines kept |",
        "|---|---|---|---|---|---|---|",
    ]
    for i, row in enumerate(rows, 1):
        lines.append(
            f"| {i} | {row['step']} | {row['question']} | {_mark(row.get('answerable'))} | "
            f"{_mark(row.get('no_answer_inside'))} | {_mark(row.get('deeper'))} | {row.get('quotes_kept', 0)} |"
        )
    t = totals(rows)
    # A dropped line may not have been a quoted one, so this share is a lower bound on the quote keep rate.
    share = t.quotes_kept / t.quoted_or_dropped if t.quoted_or_dropped else 0.0
    num, den = PARTIAL_TARGET
    partials_met = t.partials > 0 and t.partials_with_missed * den >= num * t.partials
    lines += [
        "",
        f"- Questions passing all three: {t.questions_pass}/{t.questions} "
        f"(target ≥ {QUESTION_TARGET}/18: {_met(t.questions_pass >= QUESTION_TARGET)})",
        f"- Quoted lines kept, lower bound: {share:.2f} (target ≥ {QUOTE_TARGET}: {_met(share >= QUOTE_TARGET)})",
        f"- Partial answers with a Missed line: {t.partials_with_missed}/{t.partials} "
        f"(target ≥ 5/6 of them: {_met(partials_met)})",
    ]
    return "\n".join(lines) + "\n"


def _events(response: httpx.Response) -> dict[str, dict]:
    """The SSE events by name (the last of each name wins; only done and error matter here)."""
    events = {}
    for block in response.text.strip().split("\n\n"):
        lines = [line for line in block.split("\n") if not line.startswith(":")]
        name = next((line.removeprefix("event: ") for line in lines if line.startswith("event: ")), "")
        data = "\n".join(line.removeprefix("data: ") for line in lines if line.startswith("data: "))
        events[name] = json.loads(data) if data else {}
    return events


def _round(client: httpx.Client, paper_id: str, chunk_id: str, answer: str, body: dict) -> dict:
    """Ask one question and answer it: the round as GET /quiz then shows it, or {"error": ...}."""
    asked = _events(client.post(f"/api/papers/{paper_id}/quiz/sections/{chunk_id}/rounds", json=body))
    if "done" not in asked:
        return {"error": asked.get("error", {}).get("message", "no done event")}
    round_id = asked["done"]["output_id"]
    client.post(f"/api/quiz/rounds/{round_id}/answer", json={**body, "answer": answer})
    quiz = client.get(f"/api/papers/{paper_id}/quiz").json()
    return next(r for s in quiz["sections"] for r in s["rounds"] if r["id"] == round_id)


def _row(shown: dict, answer: str, partial: bool) -> dict:
    check = shown.get("check") or {}
    lines = check.get("lines", [])
    return {
        "step": shown.get("step", "?"),
        "question": shown.get("question") or f"(failed: {shown.get('error')})",
        "answer": answer,
        "check": lines,
        "partial": partial,
        "quotes_kept": sum(bool(line["quote"]) for line in lines if line["verdict"] in ("got", "missed")),
        "dropped": check.get("dropped", 0),
        "missed_lines": sum(line["verdict"] == "missed" for line in lines),
        "answerable": None,
        "no_answer_inside": None,
        "deeper": None,
    }


def run(sheet: dict, api: str, model_id: str | None) -> list[dict]:
    body = {"model_id": model_id, "confirm_remote": True}
    rows = []
    with httpx.Client(base_url=api, timeout=600) as client:
        for paper in sheet["papers"]:
            for section in paper["sections"]:
                client.put(f"/api/papers/{paper['paper_id']}/section-reads/{section['chunk_id']}")
                for i, answer in enumerate(section["answers"]):
                    shown = _round(client, paper["paper_id"], section["chunk_id"], answer, body)
                    rows.append(_row(shown, answer, partial=i > 0))
    return rows


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    run_p = sub.add_parser("run")
    run_p.add_argument("sheet")
    run_p.add_argument("out")
    run_p.add_argument("--api", default="http://localhost:8000")
    run_p.add_argument("--model-id")
    sum_p = sub.add_parser("summarise")
    sum_p.add_argument("judged")
    sum_p.add_argument("report")
    args = parser.parse_args(argv)
    if args.command == "run":
        rows = run(json.loads(Path(args.sheet).read_text()), args.api, args.model_id)
        Path(args.out).write_text(json.dumps(rows, indent=2))
    else:
        Path(args.report).write_text(summarise(json.loads(Path(args.judged).read_text())))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
