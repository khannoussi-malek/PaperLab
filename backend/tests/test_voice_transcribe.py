import struct

import httpx
import pytest

from app.api.deps import resolve_speech
from app.api.voice import BAD_DICTATION, MAX_UTTERANCE_BYTES
from app.providers.speech import NOT_RUNNING, FakeSpeech, SidecarSpeech

pytestmark = pytest.mark.anyio

SAMPLES = struct.pack("<3f", 0.1, -0.2, 0.3)


def post(client, body: bytes):
    return client.post("/api/voice/transcribe", content=body, headers={"Content-Type": "application/octet-stream"})


async def test_dictation_gives_back_the_words_heard(app, client):
    app.dependency_overrides[resolve_speech] = lambda: FakeSpeech(transcript="  Small models suffice.  ")

    reply = await post(client, SAMPLES)

    assert (reply.status_code, reply.json()) == (200, {"text": "Small models suffice."})


@pytest.mark.parametrize("body", [b"", SAMPLES[:-1], bytes(MAX_UTTERANCE_BYTES + 4)], ids=["empty", "odd", "too long"])
async def test_a_recording_that_cannot_be_samples_is_refused(app, client, body):
    app.dependency_overrides[resolve_speech] = lambda: FakeSpeech()

    reply = await post(client, body)

    assert (reply.status_code, reply.json()["detail"]) == (422, BAD_DICTATION)


async def test_voice_off_says_how_to_turn_it_on(app, client):
    def refused(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    app.dependency_overrides[resolve_speech] = lambda: SidecarSpeech("http://voice", httpx.MockTransport(refused))

    reply = await post(client, SAMPLES)

    assert (reply.status_code, reply.json()["detail"]) == (503, NOT_RUNNING)
