"""Authenticated server-side proxy for HarvestAI's ElevenLabs Studio."""

from typing import Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.deps import get_current_user
from app.models import User

router = APIRouter(
    prefix="/elevenlabs",
    tags=["elevenlabs"],
    dependencies=[Depends(get_current_user)],
)
BASE_URL = "https://api.elevenlabs.io/v1"
MAX_UPLOAD_BYTES = 25 * 1024 * 1024


def _headers() -> dict[str, str]:
    if not settings.ELEVENLABS_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="ElevenLabs is not configured. Add ELEVENLABS_API_KEY to the backend environment.",
        )
    return {"xi-api-key": settings.ELEVENLABS_API_KEY}


def _raise_upstream_error(response: httpx.Response) -> None:
    message = "ElevenLabs could not complete this request. Check account access and configuration."
    try:
        payload = response.json()
        detail = payload.get("detail", {}) if isinstance(payload, dict) else {}
        message = (
            detail.get("message") if isinstance(detail, dict) else detail
        ) or (payload.get("message") if isinstance(payload, dict) else None) or message
    except (ValueError, TypeError):
        pass
    if not isinstance(message, str):
        message = "ElevenLabs rejected the request. Check the selected model, voice, or account access."
    raise HTTPException(status_code=502, detail=message[:400])


def _audio_response(response: httpx.Response) -> Response:
    return Response(
        content=response.content,
        media_type=response.headers.get("content-type", "audio/mpeg").split(";")[0],
        headers={"Cache-Control": "no-store"},
    )


async def _read_upload(file: UploadFile) -> bytes:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio uploads must be 25 MB or smaller.")
    if not content:
        raise HTTPException(status_code=400, detail="Choose an audio or video file first.")
    return content


@router.get("/status")
def get_status(_: User = Depends(get_current_user)):
    return {
        "configured": bool(settings.ELEVENLABS_API_KEY),
        "agent_ready": bool(settings.ELEVENLABS_AGENT_ID),
    }


@router.get("/voices")
async def list_voices(_: User = Depends(get_current_user)):
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get(
            f"{BASE_URL}/v2/voices", headers=_headers(), params={"page_size": 100}
        )
    if response.is_error:
        _raise_upstream_error(response)
    return response.json()


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice_id: str = Field(min_length=3, max_length=100)
    model_id: str = Field(default="eleven_v4_turbo", max_length=80)
    language_code: Optional[str] = Field(default=None, max_length=10)


@router.post("/speech")
async def text_to_speech(payload: SpeechRequest, _: User = Depends(get_current_user)):
    body: dict[str, str] = {"text": payload.text, "model_id": payload.model_id}
    if payload.language_code:
        body["language_code"] = payload.language_code
    async with httpx.AsyncClient(timeout=90) as client:
        response = await client.post(
            f"{BASE_URL}/text-to-speech/{payload.voice_id}",
            headers=_headers(),
            params={"output_format": "mp3_44100_128"},
            json=body,
        )
    if response.is_error:
        _raise_upstream_error(response)
    return _audio_response(response)


@router.post("/transcribe")
async def transcribe_audio(file: UploadFile = File(...), _: User = Depends(get_current_user)):
    content = await _read_upload(file)
    form = {
        "model_id": "scribe_v2",
        "diarize": "true",
        "tag_audio_events": "true",
        "timestamps_granularity": "word",
    }
    files = {"file": (file.filename or "recording", content, file.content_type or "application/octet-stream")}
    async with httpx.AsyncClient(timeout=180) as client:
        response = await client.post(
            f"{BASE_URL}/speech-to-text", headers=_headers(), data=form, files=files
        )
    if response.is_error:
        _raise_upstream_error(response)
    return response.json()


class SoundEffectRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=1000)
    duration_seconds: Optional[float] = Field(default=5, ge=0.5, le=22)


@router.post("/sound-effects")
async def create_sound_effect(payload: SoundEffectRequest, _: User = Depends(get_current_user)):
    async with httpx.AsyncClient(timeout=90) as client:
        response = await client.post(
            f"{BASE_URL}/sound-generation",
            headers=_headers(),
            params={"output_format": "mp3_44100_128"},
            json={"text": payload.prompt, "duration_seconds": payload.duration_seconds},
        )
    if response.is_error:
        _raise_upstream_error(response)
    return _audio_response(response)


class MusicRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=4100)
    music_length_ms: int = Field(default=30000, ge=3000, le=600000)
    model_id: str = Field(default="music_v2_5", max_length=40)


@router.post("/music")
async def compose_music(payload: MusicRequest, _: User = Depends(get_current_user)):
    async with httpx.AsyncClient(timeout=240) as client:
        response = await client.post(
            f"{BASE_URL}/music",
            headers=_headers(),
            params={"output_format": "auto"},
            json=payload.model_dump(),
        )
    if response.is_error:
        _raise_upstream_error(response)
    return _audio_response(response)


@router.post("/audio-isolation")
async def isolate_audio(file: UploadFile = File(...), _: User = Depends(get_current_user)):
    content = await _read_upload(file)
    files = {"audio": (file.filename or "recording", content, file.content_type or "application/octet-stream")}
    async with httpx.AsyncClient(timeout=180) as client:
        response = await client.post(f"{BASE_URL}/audio-isolation", headers=_headers(), files=files)
    if response.is_error:
        _raise_upstream_error(response)
    return _audio_response(response)


@router.post("/voice-changer/{voice_id}")
async def change_voice(voice_id: str, file: UploadFile = File(...), _: User = Depends(get_current_user)):
    if not voice_id.replace("_", "").replace("-", "").isalnum():
        raise HTTPException(status_code=400, detail="Invalid voice ID.")
    content = await _read_upload(file)
    files = {"audio": (file.filename or "recording", content, file.content_type or "application/octet-stream")}
    async with httpx.AsyncClient(timeout=180) as client:
        response = await client.post(
            f"{BASE_URL}/voice-changer/{voice_id}",
            headers=_headers(),
            params={"output_format": "mp3_44100_128"},
            data={"model_id": "eleven_voice_changer_v2", "remove_background_noise": "true"},
            files=files,
        )
    if response.is_error:
        _raise_upstream_error(response)
    return _audio_response(response)


@router.get("/agent-session")
async def create_agent_session(_: User = Depends(get_current_user)):
    if not settings.ELEVENLABS_AGENT_ID:
        raise HTTPException(status_code=503, detail="Add ELEVENLABS_AGENT_ID to enable voice sessions.")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get(
            f"{BASE_URL}/convai/conversation/get-signed-url",
            headers=_headers(),
            params={"agent_id": settings.ELEVENLABS_AGENT_ID},
        )
    if response.is_error:
        _raise_upstream_error(response)
    return response.json()


@router.get("/phone-numbers")
async def list_agent_phone_numbers(_: User = Depends(get_current_user)):
    """Return any Twilio/SIP toll or phone numbers linked to ElevenLabs Conversational AI."""
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.get(f"{BASE_URL}/convai/phone-numbers", headers=_headers())
    if response.is_error:
        _raise_upstream_error(response)
    numbers = response.json()
    return {
        "phone_numbers": numbers if isinstance(numbers, list) else [],
        "configured": bool(isinstance(numbers, list) and len(numbers) > 0),
    }


class DubbingRequest(BaseModel):
    source_url: str = Field(min_length=8, max_length=2000)
    source_language: Optional[str] = Field(default=None, max_length=20)
    target_language: str = Field(min_length=2, max_length=20)
    reference: str = Field(default="HarvestAI localization", max_length=200)


@router.post("/dubbing")
async def create_dubbing(payload: DubbingRequest, _: User = Depends(get_current_user)):
    parsed = urlparse(payload.source_url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Use a public HTTPS URL for the source media.")
    form = {
        "source_url": payload.source_url,
        "target_language": payload.target_language,
        "model_id": "dubbing_v2.5",
        "reference": payload.reference,
    }
    if payload.source_language:
        form["source_language"] = payload.source_language
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(f"{BASE_URL}/dubbing/project", headers=_headers(), data=form)
    if response.is_error:
        _raise_upstream_error(response)
    return response.json()


@router.get("/dubbing/{project_id}")
async def get_dubbing(
    project_id: str,
    language_id: Optional[str] = Query(default=None),
    _: User = Depends(get_current_user),
):
    if not project_id.startswith("dubbing_"):
        raise HTTPException(status_code=400, detail="Invalid dubbing project ID.")
    path = f"{BASE_URL}/dubbing/project/{project_id}"
    if language_id:
        if not language_id.startswith("language_"):
            raise HTTPException(status_code=400, detail="Invalid dubbing language ID.")
        path += f"/language/{language_id}"
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get(path, headers=_headers())
    if response.is_error:
        _raise_upstream_error(response)
    return response.json()
