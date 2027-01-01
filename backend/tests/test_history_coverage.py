"""No change can skip the history (M42.1). The syntax tree of every function in app/ and mcp_server/ is read. A function
that changes a tracked thing must record it in the history, or be exempt here with a reason. The scan follows aliases
and helper imports (see `scan_source`), and its own rules are tested on small inline sources below."""

import ast
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
SCANNED = (BACKEND / "app", BACKEND / "mcp_server")
HISTORY_PACKAGE = "app.core.history"
# Names that make a change to a tracked table (as written in the source, aliases included: `delete_rows`).
TRACKED_TABLES = {"Note", "workspace_papers"}
WRITE_CALLS = {"insert", "pg_insert", "update", "delete", "delete_rows"}
# The columns a person's choices are kept in: an assignment, keyword or dict key with one of these is a change.
TRACKED_COLUMNS = {"stage1_status", "stage2_status", "research_question", "inclusion_criteria", "exclusion_criteria"}
HISTORY_CALLS = {"record", "created", "edited", "before_edit", "deleted", "first_decisions", "full_text_decisions"}
SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)

EXEMPT = {
    "app.core.notes.notes.set_papers": "links only",
    "app.core.notes.note_charts.attach_chart": "links only",
    "app.core.notes.note_charts.detach_chart": "links only",
    "app.core.citations.citations_import_notes._add_note": "recorded by _file",
    "app.core.workspaces.package_screening_import._place_hit": "recorded by rebuild",
    "app.core.workspaces.package_screening_import._eligibility_rows": "recorded by rebuild",
    "app.core.workspaces.package_import._workspace_row": "recorded by _write_package",
}


@dataclass(frozen=True)
class Writer:
    name: str  # module.function, methods as module.Class.method, nested as module.outer.inner
    records: bool  # it calls a history function (directly, or as module.function)


def _callee(call: ast.Call) -> str | None:
    if isinstance(call.func, ast.Name):
        return call.func.id
    if isinstance(call.func, ast.Attribute):
        return call.func.attr
    return None


def _own_nodes(fn) -> list[ast.AST]:
    """The nodes of a function's own body. Nested functions, classes and lambdas are left out: each is scanned alone."""
    nodes, stack = [], list(fn.body)
    while stack:
        node = stack.pop()
        if isinstance(node, SCOPES):
            continue
        nodes.append(node)
        stack.extend(ast.iter_child_nodes(node))
    return nodes


def _mentions_table(call: ast.Call) -> bool:
    parts = [*call.args, *(kw.value for kw in call.keywords)]
    return any(isinstance(n, ast.Name) and n.id in TRACKED_TABLES for part in parts for n in ast.walk(part))


def _chain_writes(call: ast.Call) -> bool:
    """`insert(workspace_papers).values(...).on_conflict_do_nothing()`: any call in the chain is the write."""
    node: ast.AST | None = call
    while isinstance(node, ast.Call):
        if _callee(node) in WRITE_CALLS and _mentions_table(node):
            return True
        node = node.func.value if isinstance(node.func, ast.Attribute) else None
    return False


def _dict_writes(nodes: list[ast.AST]) -> bool:
    """A dict with a tracked key that reaches `.values(...)`: inline, or through a name given to `.values(name)`."""

    def tracked_dict(node: ast.AST) -> bool:
        return isinstance(node, ast.Dict) and any(
            isinstance(key, ast.Constant) and key.value in TRACKED_COLUMNS for key in node.keys
        )

    given = {arg.id for n in nodes if isinstance(n, ast.Call) and _callee(n) == "values" for arg in n.args
             if isinstance(arg, ast.Name)}  # fmt: skip
    for n in nodes:
        if isinstance(n, ast.Call) and _callee(n) == "values":
            if any(tracked_dict(d) for arg in n.args for d in ast.walk(arg)):
                return True
        if isinstance(n, ast.Assign) and tracked_dict(n.value):
            if any(isinstance(t, ast.Name) and t.id in given for t in n.targets):
                return True
    return False


def _call_writes(call: ast.Call, names_a_column: bool) -> bool:
    callee = _callee(call)
    keyword_column = any(kw.arg in TRACKED_COLUMNS for kw in call.keywords)
    if _chain_writes(call):
        return True
    if callee == "values" and keyword_column:
        return True
    if callee == "Note" or (callee == "Workspace" and keyword_column):
        return True
    return callee == "setattr" and names_a_column


def _writes(nodes: list[ast.AST]) -> bool:
    names_a_column = any(isinstance(c, ast.Constant) and c.value in TRACKED_COLUMNS for n in nodes for c in ast.walk(n))
    for n in nodes:
        if isinstance(n, ast.Call) and _call_writes(n, names_a_column):
            return True
        if isinstance(n, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            if any(isinstance(a, ast.Attribute) and a.attr in TRACKED_COLUMNS for t in targets for a in ast.walk(t)):
                return True
    return _dict_writes(nodes)


def _history_names(tree: ast.AST) -> tuple[set[str], set[str]]:
    """Local names bound to history functions (`from app.core.history.record import record`), and local names of
    history modules (`from app.core.history import note_changes`)."""
    direct, modules = set(), set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith(HISTORY_PACKAGE):
            for alias in node.names:
                local = alias.asname or alias.name
                if alias.name in HISTORY_CALLS:
                    direct.add(local)
                else:
                    modules.add(local)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.startswith(HISTORY_PACKAGE):
                    modules.add(alias.asname or alias.name)
    return direct, modules


def _records(nodes: list[ast.AST], direct: set[str], modules: set[str]) -> bool:
    for n in nodes:
        if not isinstance(n, ast.Call):
            continue
        if isinstance(n.func, ast.Name) and n.func.id in direct:
            return True
        if (
            isinstance(n.func, ast.Attribute)
            and n.func.attr in HISTORY_CALLS
            and isinstance(n.func.value, ast.Name)
            and n.func.value.id in modules
        ):
            return True
    return False


def _functions(node: ast.AST, prefix: str) -> Iterator[tuple[str, ast.AST]]:
    for child in ast.iter_child_nodes(node):
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            name = f"{prefix}.{child.name}"
            if not isinstance(child, ast.ClassDef):
                yield name, child
            yield from _functions(child, name)
        else:
            yield from _functions(child, prefix)


def _fed_to_insert(tree: ast.AST) -> set[str]:
    """Names of the functions called inside an insert's arguments (`_insert_rows(s, M, _rows(doc))`): the rows they
    build are what gets written."""
    fed: set[str] = set()
    for call in ast.walk(tree):
        if isinstance(call, ast.Call) and "insert" in (_callee(call) or ""):
            fed |= {n.func.id for n in ast.walk(call) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)}
    return fed


def _tracked_row(nodes: list[ast.AST]) -> bool:
    return any(
        isinstance(n, ast.Dict) and any(isinstance(k, ast.Constant) and k.value in TRACKED_COLUMNS for k in n.keys)
        for n in nodes
    )


def scan_source(source: str, module: str) -> list[Writer]:
    """The functions in `source` that change a tracked thing, each with whether it records the change."""
    tree = ast.parse(source)
    direct, modules = _history_names(tree)
    fed = _fed_to_insert(tree)
    found = []
    for name, fn in _functions(tree, module):
        nodes = _own_nodes(fn)
        if _writes(nodes) or (fn.name in fed and _tracked_row(nodes)):
            found.append(Writer(name, _records(nodes, direct, modules)))
    return found


def tracked_writers() -> list[Writer]:
    found = []
    for root in SCANNED:
        for path in sorted(root.rglob("*.py")):
            parts = path.relative_to(BACKEND).with_suffix("").parts
            module = ".".join(p for p in parts if p != "__init__")
            found += scan_source(path.read_text(), module)
    return found


def test_every_tracked_writer_records_its_history():
    missing = [w.name for w in tracked_writers() if w.name not in EXEMPT and not w.records]
    assert missing == [], "these change tracked data without recording it in the history (or add an exemption)"


def test_no_exemption_is_stale():
    assert set(EXEMPT) <= {w.name for w in tracked_writers()}, "drop these exemptions: they no longer change anything"


# ---- the scan itself: each form of write, and of record, is caught; reads and models are not ----

HEAD = (
    "from app.core.history import note_changes\n"
    "from app.core.history.record import record\n"
    "from sqlalchemy import delete as delete_rows\n"
)


@pytest.mark.parametrize(
    "body",
    [
        "delete_rows(workspace_papers).where(workspace_papers.c.paper_id == p)",
        "pg_insert(workspace_papers).values(workspace_id=w, paper_id=p).on_conflict_do_nothing()",
        "insert(workspace_papers).values(workspace_id=w, paper_id=p)",
        "update(Note).where(Note.id == n).values(body='x')",
        "delete(Note).where(Note.id == n)",
        "Note(body='x', provenance='human')",
        "Workspace(name='n', research_question='q')",
        "ws.inclusion_criteria = value",
        "setattr(ws, 'research_question', value)",
        "update(WorkspaceSearchHit).values(stage2_status=None)",
        "pg_insert(X).values(row)\nrow = {'stage1_status': s, 'paper_id': p}",
        "pg_insert(X).values({'stage2_status': s})",
    ],
)
def test_each_form_of_change_is_caught(body):
    source = f"{HEAD}def change(p, w, n, ws, s, value, row=None):\n" + "".join(f"    {x}\n" for x in body.split("\n"))
    assert [w.name for w in scan_source(source, "m")] == ["m.change"]
    assert [w.records for w in scan_source(source, "m")] == [False]


@pytest.mark.parametrize(
    "body",
    [
        "record(session, [change])",  # imported from app.core.history.record
        "note_changes.created(session, [n])",  # a history module, called as module.function
    ],
)
def test_a_history_call_counts_as_recording(body):
    source = f"{HEAD}def change(session, n, change):\n    insert(workspace_papers).values(a=1)\n    {body}\n"
    assert [w.records for w in scan_source(source, "m")] == [True]


def test_a_local_name_with_a_history_name_does_not_count():
    source = "def record(x):\n    pass\n\ndef change(n):\n    Note(body='x')\n    record(n)\n"
    assert [(w.name, w.records) for w in scan_source(source, "m")] == [("m.change", False)]


def test_methods_and_nested_functions_are_scanned_on_their_own():
    source = (
        f"{HEAD}class Repo:\n    def save(self, n):\n        Note(body='x')\n"
        "    def outer(self):\n        def inner(n):\n            update(Note).values(body='x')\n"
        "        inner(1)\n"
    )
    assert sorted(w.name for w in scan_source(source, "m")) == ["m.Repo.outer.inner", "m.Repo.save"]


def test_rows_an_insert_takes_are_a_change_even_when_built_elsewhere():
    source = (
        "def rows(doc):\n    return [{'stage2_status': s} for s in doc]\n\n"
        "def rebuild(session, doc):\n    await _insert_rows(session, SearchRunEligibility, rows(doc))\n"
    )
    assert [w.name for w in scan_source(source, "m")] == ["m.rows"]


@pytest.mark.parametrize(
    "source",
    [
        "def read(session):\n    return session.scalars(select(Note).where(Note.id == 1))\n",
        "def filters():\n    return HitFilters(stage1_status='relevant')\n",
        "def shape(row):\n    return {'stage1_status': row.status, 'paper_id': row.id}\n",
        "def show(ws):\n    return getattr(ws, 'research_question')\n",
        "def column(ws):\n    return ws.research_question.strip()\n",
        "from sqlalchemy.orm import Mapped\n"
        "class Note(Base):\n    body: Mapped[str] = mapped_column(Text)\n    stage1_status = None\n",
    ],
)
def test_reads_and_model_definitions_are_not_changes(source):
    assert scan_source(source, "m") == []
