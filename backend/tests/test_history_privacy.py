"""Private keys and the passphrase never leave (M42.1, design section 9): searched for byte by byte in everything that
can leave, and in the log."""

import base64
import logging
import re
import zipfile

import pytest
from mcp_fixtures import *  # noqa: F403 - the MCP tools on this test's session
from mcp_fixtures import call
from test_profile_api import picture
from test_workspace_package_export import _seeded

from app.api.profile import router
from app.core.history import people
from app.core.history.record import Change, record
from app.core.workspaces import workspace_package

pytestmark = pytest.mark.anyio
PASSPHRASE = "correct horse battery"


async def secrets(session) -> list[bytes]:
    mine = await people.my_keys(session)
    return [
        mine.signing, mine.signing.hex().encode(), base64.b64encode(mine.signing).rstrip(b"="),
        mine.receiving.encode(), mine.receiving.lower().encode(), PASSPHRASE.encode(),
    ]  # fmt: skip


@pytest.fixture
async def full_library(session, client, pdf_dir):
    """A workspace with papers and notes, some history, and a complete profile."""
    workspace, paper, *_ = await _seeded(session, pdf_dir)
    await record(session, [Change("paper.added", {}, workspace_id=workspace.id, paper_id=paper.id)])
    profile = {"name": "Malek Zebra", "affiliation": "Zebra Lab", "orcid": "0000-0002-1825-0097"}
    await client.patch("/api/profile", json=profile)
    await client.put("/api/profile/photo", files={"file": ("me.png", picture(300, 300))})
    return workspace, paper


async def test_no_answer_and_no_log_line_holds_a_key_or_the_passphrase(session, client, full_library, caplog):
    caplog.set_level(logging.DEBUG)
    workspace, paper = full_library
    answers = [(await client.get(f"/api/profile{path}")).content for path in ("", "/photo", "/qr.svg")]
    made = await client.post("/api/profile/backup", json={"passphrase": PASSPHRASE})
    assert made.status_code == 200
    answers += [made.content, str(made.headers).encode()]
    for tool, arguments in (("get_paper", {"paper_id": str(paper.id)}), ("list_notes", {"paper_id": str(paper.id)})):
        response = await call(tool, **arguments)
        assert not response.is_error, response.content
        answers.append(response.model_dump_json().encode())
    answers.append((await client.get("/openapi.json")).content)
    answers.append(caplog.text.encode())
    for secret in await secrets(session):
        assert [i for i, answer in enumerate(answers) if secret in answer] == []


async def test_every_profile_get_is_searched_above():
    gets = {route.path for route in router.routes if "GET" in route.methods}
    assert gets == {"/api/profile", "/api/profile/photo", "/api/profile/qr.svg"}


async def test_an_exported_workspace_holds_no_key_person_or_history(session, full_library):
    workspace, _ = full_library
    file = await workspace_package.export_package(session, workspace.id, pdfs=True)
    with zipfile.ZipFile(file) as package:
        content = b"\n".join(name.encode() + package.read(name) for name in package.namelist())
    me = await people.me(session)
    for secret in [*await secrets(session), me.person_id.encode(), b"Zebra", b"0000-0002-1825-0097"]:
        assert secret not in content
    assert re.search(rb"history|signature|persons", content) is None
