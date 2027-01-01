"""Your name, ID card and ID backup (M42.1). No route returns a private key; only the locked backup holds one."""

import asyncio
from typing import Annotated

import segno
from fastapi import APIRouter, Form, Response, UploadFile
from pydantic import SecretStr

from app.api.deps import SessionDep
from app.core.history import backup, people, photo
from app.domain import person_id
from app.domain.errors import NotFound
from app.models import Person
from app.schemas.profile import BackupRequest, ProfileOut, ProfileUpdate

router = APIRouter(prefix="/api/profile", tags=["profile"])
NO_STORE = {"Cache-Control": "no-store"}


async def _out(session: SessionDep, person: Person) -> ProfileOut:
    return ProfileOut(
        person_id=person.person_id,
        short_id=person_id.short(person.person_id),
        name=person.name,
        affiliation=person.affiliation,
        field=person.field,
        orcid=person.orcid,
        has_photo=await people.my_photo(session) is not None,
        card_style=person.card_style,
        updated_at=person.updated_at,
    )


@router.get("")
async def get_profile(session: SessionDep) -> ProfileOut:
    return await _out(session, await people.me(session))


@router.patch("")
async def update_profile(payload: ProfileUpdate, session: SessionDep) -> ProfileOut:
    return await _out(session, await people.update_profile(session, payload.model_dump(exclude_unset=True)))


@router.get("/photo", response_class=Response, responses={200: {"content": {"image/jpeg": {}}}})
async def get_photo(session: SessionDep) -> Response:
    if (jpeg := await people.my_photo(session)) is None:
        raise NotFound("no photo")
    return Response(jpeg, media_type="image/jpeg", headers=NO_STORE)


@router.put("/photo")
async def set_photo(file: UploadFile, session: SessionDep) -> ProfileOut:
    # One byte over the limit is enough to refuse it, without reading a huge upload into memory.
    data = await file.read(photo.MAX_UPLOAD_BYTES + 1)
    await people.set_photo(session, await asyncio.to_thread(photo.reencode, data))
    return await _out(session, await people.me(session))


@router.delete("/photo")
async def delete_photo(session: SessionDep) -> ProfileOut:
    await people.set_photo(session, None)
    return await _out(session, await people.me(session))


@router.get("/qr.svg", response_class=Response, responses={200: {"content": {"image/svg+xml": {}}}})
async def get_qr(session: SessionDep) -> Response:
    code = segno.make((await people.me(session)).person_id, error="m")
    return Response(code.svg_inline(border=0, omitsize=True), media_type="image/svg+xml", headers=NO_STORE)


@router.post("/backup", response_class=Response, responses={200: {"content": {"application/octet-stream": {}}}})
async def back_up(payload: BackupRequest, session: SessionDep) -> Response:
    locked = await backup.create(session, payload.passphrase.get_secret_value())
    name = f"paperlab-id-{person_id.short((await people.me(session)).person_id)}.paperlab-id"
    headers = {**NO_STORE, "Content-Disposition": f'attachment; filename="{name}"'}
    return Response(locked, media_type="application/octet-stream", headers=headers)


@router.post("/restore")
async def restore(file: UploadFile, passphrase: Annotated[SecretStr, Form()], session: SessionDep) -> ProfileOut:
    data = await file.read(backup.MAX_BYTES + 1)
    return await _out(session, await backup.restore(session, data, passphrase.get_secret_value()))
