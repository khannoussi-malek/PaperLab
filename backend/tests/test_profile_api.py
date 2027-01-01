"""/api/profile: your name, photo and QR code (M42.1)."""

import struct
import xml.etree.ElementTree as ElementTree
import zlib

import pymupdf
import pytest

from app.core.history import people, photo
from app.domain import person_id

pytestmark = pytest.mark.anyio


def picture(width: int, height: int, kind: str = "png") -> bytes:
    """Left half red, right half white."""
    with pymupdf.open() as doc:
        page = doc.new_page(width=width, height=height)
        page.draw_rect((0, 0, width / 2, height), fill=(1, 0, 0), color=None)
        return page.get_pixmap().tobytes(kind)


def with_exif(jpeg: bytes) -> bytes:
    """The JPEG as a phone held upright saves it: turned on its side, with a note to turn it, and a hidden text."""
    ifd = struct.pack(">HHHIHHHHII", 2, 0x0112, 3, 1, 6, 0, 0x010E, 2, 16, 38) + b"\0\0\0\0"
    exif = b"Exif\0\0MM\0*\0\0\0\x08" + ifd + b"SECRET-LOCATION\0"
    return jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif + jpeg[2:]


def huge_png() -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    header = struct.pack(">IIBBBBB", 25_000, 20_000, 8, 2, 0, 0, 0)
    body = chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"\0" * 100_000)) + chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + body


async def send(client, data: bytes):
    return await client.put("/api/profile/photo", files={"file": ("me.png", data)})


async def test_a_new_library_has_an_id_and_an_empty_profile(client):
    profile = (await client.get("/api/profile")).json()
    person_id.decode(profile["person_id"])
    assert profile["short_id"] == person_id.short(profile["person_id"])
    empty = {"name": None, "affiliation": None, "field": None, "orcid": None, "has_photo": False}
    assert empty.items() <= profile.items() and profile["card_style"] == "index_card"


async def test_only_the_fields_sent_change(client):
    await client.patch("/api/profile", json={"name": "<script>alert(1)</script>", "field": "SE"})
    response = await client.patch("/api/profile", json={"field": None, "card_style": "first_page"})
    got = response.json()
    assert (got["name"], got["field"], got["card_style"]) == ("<script>alert(1)</script>", None, "first_page")


@pytest.mark.parametrize(
    "bad", [{"email": "a@b.c"}, {"person_id": "x"}, {"card_style": "neon"}, {"card_style": None}, {"name": "x" * 121},
            {"name": 5}, {"orcid": "1234"}]
)  # fmt: skip
async def test_a_bad_profile_is_422(client, bad):
    assert (await client.patch("/api/profile", json=bad)).status_code == 422


async def test_the_qr_code_is_plain_svg_of_the_full_id(client):
    response = await client.get("/api/profile/qr.svg")
    root = ElementTree.fromstring(response.text)
    assert response.headers["content-type"] == "image/svg+xml" and root.attrib["viewBox"]
    assert {e.tag.split("}")[-1] for e in root.iter()} == {"svg", "path"}


async def test_a_photo_becomes_a_small_square_jpeg(client):
    assert (await client.get("/api/profile/photo")).status_code == 404
    assert (await send(client, picture(900, 600))).json()["has_photo"] is True
    response = await client.get("/api/profile/photo")
    stored = pymupdf.Pixmap(response.content)
    assert (stored.width, stored.height) == (photo.SIDE, photo.SIDE) and len(response.content) <= 50_000
    assert response.headers["content-type"] == "image/jpeg" and response.content.startswith(b"\xff\xd8\xff")
    left, right = stored.pixel(30, 128), stored.pixel(225, 128)
    assert left[0] > 200 > left[1] and min(right) > 200  # the middle of the picture, both halves

    assert (await client.delete("/api/profile/photo")).json()["has_photo"] is False
    assert (await client.get("/api/profile/photo")).status_code == 404


async def test_a_phone_photo_stands_upright_and_loses_its_hidden_data(client):
    data = with_exif(picture(900, 600, "jpeg"))
    assert b"SECRET-LOCATION" in data
    await send(client, data)
    stored = (await client.get("/api/profile/photo")).content
    assert b"SECRET" not in stored and b"Exif" not in stored
    image = pymupdf.Pixmap(stored)
    top, bottom = image.pixel(128, 30), image.pixel(128, 225)
    assert top[0] > 200 > top[1] and min(bottom) > 200


@pytest.mark.parametrize(
    "data, error",
    [
        (b"hello", "not_a_photo"), (b"", "not_a_photo"), (b"%PDF-1.7 hi", "not_a_photo"),
        (b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>", "not_a_photo"),
        (b"\x89PNG\r\n\x1a\nbroken", "not_a_photo"), (huge_png(), "photo_too_large"),
        (b"\x89PNG\r\n\x1a\n" + b"0" * photo.MAX_UPLOAD_BYTES, "photo_too_large"),
    ],
    ids=["text", "empty", "pdf", "svg", "broken", "huge picture", "huge file"],
)
async def test_a_bad_photo_is_refused_and_the_old_one_stays(client, session, data, error):
    await send(client, picture(300, 300))
    before = await people.my_photo(session)
    response = await send(client, data)
    assert (response.status_code, response.json()["detail"]) == (422, error)
    assert await people.my_photo(session) == before
