"""The first-pass eval (M81 spec §9): run marks, the background list and the five Cs draft on real papers through a
running PaperLab, then summarise the judgements.

    uv run python scripts/pass1_eval.py run PAPER_ID... --out OUT.json [--api http://localhost:8000] [--model-id ID]
    uv run python scripts/pass1_eval.py summarise JUDGED.json REPORT.md

`run` marks each paper, keeps up to KEEP_FOR_DRAFT marks spread over the paper (as a reader keeping their pick would),
fetches its references, lists its background and drafts its five Cs. It writes every judged item with an empty
judging field (`category_ok`, `pointer_relevant`, `supported`) for a person to fill in. Running it calls a real model:
owner's yes first.
"""

import argparse
import json
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

KEEP_RATE_TARGET = 0.7  # share of the model's mark lines the rule keeps
CATEGORY_TARGET = 0.8  # share of judged marks in the right category (24 of 30 for three papers)
POINTER_TARGET = 0.7  # share of [Rk] pointers judged relevant
SUPPORTED_TARGET = 0.83  # share of draft lines supported by their cited marks (10 of 12 for three papers)
JUDGED_MARKS_PER_PAPER = 10
KEEP_FOR_DRAFT = 12
REFS_WAIT_SECONDS = 180


@dataclass(frozen=True)
class Totals:
    marks_kept: int
    marks_dropped: int
    categories: int
    categories_ok: int
    pointers: int
    pointers_relevant: int
    invented: int
    unknown_refs: int  # papers whose references never arrived, so their invented count is unknown
    lines: int
    lines_supported: int


def totals(result: dict) -> Totals:
    """Pure: the counts the targets are judged on."""
    papers = [p for p in result["papers"] if "error" not in p]
    marks = [m for p in papers for m in p["judged_marks"]]
    pointers = [b for p in papers for b in p["background"] if b["ref_title"]]
    lines = [line for p in papers for line in p["draft"]]
    return Totals(
        marks_kept=sum(p["marks_kept"] for p in papers),
        marks_dropped=sum(p["marks_dropped"] for p in papers),
        categories=len(marks),
        categories_ok=sum(bool(m.get("category_ok")) for m in marks),
        pointers=len(pointers),
        pointers_relevant=sum(bool(b.get("pointer_relevant")) for b in pointers),
        invented=sum(p["invented_pointers"] or 0 for p in papers),
        unknown_refs=sum(p["invented_pointers"] is None for p in papers),
        lines=len(lines),
        lines_supported=sum(bool(line.get("supported")) for line in lines),
    )


def _met(ok: bool) -> str:
    return "met" if ok else "**not met**"


def _share(part: int, whole: int) -> float:
    return part / whole if whole else 0.0


def summarise(result: dict) -> str:
    """Pure: the markdown report, one section per check, then the totals against the targets."""
    t = totals(result)
    keep_rate = _share(t.marks_kept, t.marks_kept + t.marks_dropped)
    relevant = _share(t.pointers_relevant, t.pointers)
    right = _share(t.categories_ok, t.categories)
    supported = _share(t.lines_supported, t.lines)
    unknown = f", unknown for {t.unknown_refs} paper(s) whose references never arrived" if t.unknown_refs else ""
    out = [f"Model: {result.get('model', '?')}", ""]
    out += [f"- Failed: {p['paper_id']}: {p['error']}" for p in result["papers"] if "error" in p]
    for paper in (p for p in result["papers"] if "error" not in p):
        out += [f"## {paper['title']}", "", "| Mark | Category | Right? |", "|---|---|---|"]
        out += [
            f"| {m['quote'][:90]} | {m['category']} | {_yes(m.get('category_ok'))} |" for m in paper["judged_marks"]
        ]
        out += ["", "| Assumes | Pointer | Relevant? |", "|---|---|---|"]
        out += [
            f"| {b['text']} | {b['ref_title'] or 'no source found'} | {_yes(b.get('pointer_relevant'))} |"
            for b in paper["background"]
        ]
        out += ["", "| C | Line | Supported? |", "|---|---|---|"]
        out += [f"| {line['c']} | {line['text']} | {_yes(line.get('supported'))} |" for line in paper["draft"]]
        out += [""]
    out += [
        f"- Mark lines kept by the rule: {keep_rate:.2f} "
        f"(target ≥ {KEEP_RATE_TARGET}: {_met(keep_rate >= KEEP_RATE_TARGET)})",
        f"- Marks in the right category: {t.categories_ok}/{t.categories} "
        f"(target ≥ {CATEGORY_TARGET} of them: {_met(right >= CATEGORY_TARGET)})",
        f"- Pointers judged relevant: {relevant:.2f} of {t.pointers} "
        f"(target ≥ {POINTER_TARGET}: {_met(relevant >= POINTER_TARGET)})",
        f"- Invented pointers: {t.invented}{unknown} (target 0: {_met(t.invented == 0 and not t.unknown_refs)})",
        f"- Draft lines supported by their marks: {t.lines_supported}/{t.lines} "
        f"(target ≥ {SUPPORTED_TARGET} of them: {_met(supported >= SUPPORTED_TARGET)})",
    ]
    return "\n".join(out) + "\n"


def _yes(value: bool | None) -> str:
    return {True: "yes", False: "no", None: "–"}[value]


def spread(items: list, n: int) -> list:
    """Pure: up to n items evenly spread over the list, in order."""
    if len(items) <= n:
        return list(items)
    step = len(items) / n
    return [items[int(i * step)] for i in range(n)]


def _events(response: httpx.Response) -> dict[str, list[dict]]:
    """The SSE events by name, every one kept."""
    events: dict[str, list[dict]] = {}
    for block in response.text.strip().split("\n\n"):
        lines = [line for line in block.split("\n") if not line.startswith(":")]
        name = next((line.removeprefix("event: ") for line in lines if line.startswith("event: ")), "")
        data = "\n".join(line.removeprefix("data: ") for line in lines if line.startswith("data: "))
        events.setdefault(name, []).append(json.loads(data) if data else {})
    return events


def _stream(client: httpx.Client, path: str, body: dict) -> dict[str, list[dict]]:
    events = _events(client.post(path, json=body))
    if "error" in events:  # stop here: reading the paper's output now would judge an older run's
        raise RuntimeError(f"{path}: {events['error'][-1].get('message')}")
    return events


def _marks(client: httpx.Client, pid: str, body: dict) -> tuple[dict, list[dict]]:
    done = (_stream(client, f"/api/papers/{pid}/marks/run", body).get("done") or [{"kept": 0, "dropped": 0}])[-1]
    marks = client.get(f"/api/papers/{pid}/marks").json()["marks"]
    return done, marks


def _references(client: httpx.Client, pid: str) -> set[str] | None:
    """Fetches the paper's references and waits for them; the ids of its cited ones, None if they never arrive."""
    client.post(f"/api/papers/{pid}/references/refresh")
    deadline = time.monotonic() + REFS_WAIT_SECONDS
    while time.monotonic() < deadline:
        refs = client.get(f"/api/papers/{pid}/references", params={"direction": "cites"}).json()
        if refs["state"] in ("ready", "failed"):
            return {row["id"] for row in refs["rows"]}
        time.sleep(3)
    return None


def _paper(client: httpx.Client, pid: str, body: dict) -> dict:
    title = client.get(f"/api/papers/{pid}").json()["title"]
    print(f"{title[:70]}: marks", file=sys.stderr)
    done, marks = _marks(client, pid, body)
    for mark in spread(marks, KEEP_FOR_DRAFT):
        client.patch(f"/api/marks/{mark['id']}", json={"state": "kept"})
    judged = [{"id": m["id"], "category": m["category"], "quote": m["quote"], "category_ok": None}
              for m in spread(marks, JUDGED_MARKS_PER_PAPER)]  # fmt: skip
    print("  references, background", file=sys.stderr)
    cited = _references(client, pid)
    _stream(client, f"/api/papers/{pid}/background/run", body)
    items = client.get(f"/api/papers/{pid}/plan").json()["items"]
    background = [{"text": i["text"], "ref_title": (i["ref"] or {}).get("title"), "pointer_relevant": None}
                  for i in items if i["kind"] == "background"]  # fmt: skip
    invented = None if cited is None else sum(1 for i in items if i["ref"] and i["ref"]["id"] not in cited)
    print("  five Cs draft", file=sys.stderr)
    _stream(client, f"/api/papers/{pid}/five-cs/draft", body)
    draft = client.get(f"/api/papers/{pid}/five-cs/draft").json() or {"lines": []}
    quote_of = {m["id"]: m["quote"] for m in client.get(f"/api/papers/{pid}/marks").json()["marks"]}
    lines = [{"c": line["c"], "text": line["text"], "cites": [quote_of.get(m["id"], "(gone)") for m in line["marks"]],
              "supported": None} for line in draft["lines"]]  # fmt: skip
    return {
        "paper_id": pid, "title": title, "marks_kept": done["kept"], "marks_dropped": done["dropped"],
        "judged_marks": judged, "background": background,
        "questions": [i["text"] for i in items if i["kind"] == "question"],
        "invented_pointers": invented, "draft": lines,
    }  # fmt: skip


def _raise_for_status(response: httpx.Response) -> None:
    if response.is_error:
        response.read()
        raise RuntimeError(f"HTTP {response.status_code} {response.request.url.path}: {response.text[:300]}")


def run(paper_ids: list[str], api: str, model_id: str | None, out: Path) -> None:
    """Writes OUT after every paper, so a failure keeps the papers already done; a failed paper is kept as its error."""
    body = {"model_id": model_id, "confirm_remote": True}
    result: dict = {"model": model_id, "papers": []}
    hooks = {"response": [_raise_for_status]}
    with httpx.Client(base_url=api, timeout=1800, event_hooks=hooks) as client:
        for pid in paper_ids:
            try:
                result["papers"].append(_paper(client, pid, body))
            except (httpx.HTTPError, RuntimeError, KeyError, ValueError) as exc:
                print(f"  failed: {exc}", file=sys.stderr)
                result["papers"].append({"paper_id": pid, "error": str(exc)})
            out.write_text(json.dumps(result, indent=2))


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    run_p = sub.add_parser("run")
    run_p.add_argument("paper_ids", nargs="+")
    run_p.add_argument("--out", required=True)
    run_p.add_argument("--api", default="http://localhost:8000")
    run_p.add_argument("--model-id")
    sum_p = sub.add_parser("summarise")
    sum_p.add_argument("judged")
    sum_p.add_argument("report")
    args = parser.parse_args(argv)
    if args.command == "run":
        run(args.paper_ids, args.api, args.model_id, Path(args.out))
    else:
        Path(args.report).write_text(summarise(json.loads(Path(args.judged).read_text())))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
