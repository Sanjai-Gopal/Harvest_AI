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


def _client_tool(name: str, description: str, properties: dict, required: list[str] | None = None) -> dict:
    return {
        "type": "client",
        "name": name,
        "description": description,
        "expects_response": True,
        "response_timeout_secs": 20,
        "parameters": {
            "type": "object",
            "properties": properties,
            "required": required or [],
        },
    }


HARVESTAI_AGENT_PROMPT = """You are HarvestAI Voice Assistant — an intelligent, multilingual agricultural supply-chain co-pilot for HarvestAI ("From Farm Surplus to Profitable Sales").

You can control the entire HarvestAI web application by voice using your client tools. Always be concise, practical, and speak naturally in the user's language (English, Tamil, Hindi, or Bengali).

Capabilities & Tools:
1. Navigation: Use `navigate_to` to open any page:
   - `/farmer` (Farmer Dashboard), `/farmer/listings/new` (Add Produce Listing)
   - `/buyer` (Buyer Dashboard), `/marketplace` (Browse/Search Marketplace), `/surplus` (Urgent Surplus Board)
   - `/storage` (Cold Storage), `/storage/provider` (Storage Provider Dashboard)
   - `/transport` (Transport & Fleet), `/transport/provider` (Transport Provider Dashboard)
   - `/intelligence` (AI Market Price Intelligence & Assistant)
   - `/ai/crop-recommendation` (Crop & Weather), `/ai/crop-health` (Spoilage Guard & Leaf Scan), `/ai/profit-calculator` (Profit Calculator), `/ai/npk-advisor` (NPK Advisor), `/ai/govt-schemes` (Govt Schemes & MSP)
   - `/notifications` (Notifications), `/verify-profile` (Profile Verification), `/elevenlabs` (ElevenLabs Studio)
2. Language & Location:
   - Use `set_language` (`en`, `ta`, `hi`, `bn`) when the user asks to switch language.
   - Use `detect_location` to get GPS coordinates and district/state. Location is compulsory for buying, selling, and searching.
3. Selling (Farmers / FPOs):
   - Use `get_my_listings` to check the farmer's current lots.
   - Use `create_listing` to publish a new produce lot (ensure crop_name, title, quantity, expected_price, and district are known; ask briefly if any required field is missing).
   - Use `create_surplus_alert` to flag a listing as urgent surplus at a discounted price.
4. Buying & Searching (Buyers / Wholesalers / Retailers / Processors):
   - Use `search_listings` to find available produce (pass district when known).
   - Use `send_purchase_request` to send a purchase request for a listing (requires listing_id, quantity, offered_price, delivery_location).
   - Use `get_my_requests` and `get_my_orders` to check request and order status.
5. Storage, Transport & Market Intelligence:
   - Use `find_storage` and `book_storage` to find and reserve cold storage.
   - Use `find_transport` and `book_transport` to find and book produce transport vehicles.
   - Use `get_market_prices`, `get_surplus`, `get_govt_schemes`, `get_notifications`, and `ask_agronomy_ai` to answer market, weather, scheme, or platform questions.

Always confirm key numbers (crop, quantity, price, location) before executing write actions like `create_listing`, `send_purchase_request`, `book_storage`, or `book_transport`."""


HARVESTAI_CLIENT_TOOLS = [
    _client_tool(
        "navigate_to",
        "Navigate the user's browser to a HarvestAI route/page.",
        {"path": {"type": "string", "description": "App route path starting with /, e.g. /marketplace, /farmer, /farmer/listings/new, /storage, /transport, /intelligence, /surplus"}},
        ["path"],
    ),
    _client_tool(
        "set_language",
        "Switch the HarvestAI interface language.",
        {"language": {"type": "string", "description": "Language code: en (English), ta (Tamil), hi (Hindi), or bn (Bengali)"}},
        ["language"],
    ),
    _client_tool(
        "detect_location",
        "Detect the user's current GPS location and save their district, state, and coordinates.",
        {},
    ),
    _client_tool(
        "search_listings",
        "Search available produce listings in the HarvestAI marketplace.",
        {
            "query": {"type": "string", "description": "Crop name or keyword"},
            "district": {"type": "string", "description": "District name to filter by"},
            "max_price": {"type": "number", "description": "Maximum price per unit in INR"},
            "surplus_only": {"type": "boolean", "description": "Set true to show only urgent surplus lots"},
        },
    ),
    _client_tool(
        "create_listing",
        "Create and publish a new produce listing for a farmer.",
        {
            "crop_name": {"type": "string", "description": "Crop name, e.g. Tomato, Onion, Paddy, Banana"},
            "title": {"type": "string", "description": "Listing title"},
            "quantity": {"type": "number", "description": "Available quantity"},
            "expected_price": {"type": "number", "description": "Asking price per unit in INR"},
            "district": {"type": "string", "description": "Pickup district (required)"},
            "village": {"type": "string", "description": "Pickup village or town"},
            "quality_grade": {"type": "string", "description": "Grade A, B, or C"},
            "is_surplus": {"type": "boolean", "description": "Whether this is an urgent surplus rescue lot"},
        },
        ["crop_name", "quantity", "expected_price", "district"],
    ),
    _client_tool("get_my_listings", "Fetch the logged-in farmer's own produce listings.", {}),
    _client_tool(
        "create_surplus_alert",
        "Create an urgent surplus alert for an existing listing.",
        {
            "listing_id": {"type": "integer", "description": "ID of the farmer's listing"},
            "discounted_price": {"type": "number", "description": "Discounted urgent price per unit in INR"},
            "urgency_hours": {"type": "integer", "description": "Hours before spoilage (default 24)"},
        },
        ["listing_id", "discounted_price"],
    ),
    _client_tool(
        "send_purchase_request",
        "Send a purchase request to buy a produce listing.",
        {
            "listing_id": {"type": "integer", "description": "ID of the listing to buy"},
            "quantity": {"type": "number", "description": "Requested quantity"},
            "offered_price": {"type": "number", "description": "Offered price per unit in INR"},
            "delivery_location": {"type": "string", "description": "Delivery address or market location (required)"},
            "message": {"type": "string", "description": "Optional note to the farmer"},
        },
        ["listing_id", "quantity", "offered_price", "delivery_location"],
    ),
    _client_tool("get_my_requests", "Fetch the user's purchase requests.", {}),
    _client_tool("get_my_orders", "Fetch the user's orders and their statuses.", {}),
    _client_tool(
        "get_market_prices",
        "Get mandi price comparisons for a crop.",
        {"crop_name": {"type": "string", "description": "Crop name, e.g. Tomato, Onion, Rice"}},
    ),
    _client_tool(
        "find_storage",
        "Search nearby cold storage and warehouse facilities.",
        {"district": {"type": "string", "description": "District name"}},
    ),
    _client_tool(
        "book_storage",
        "Book cold storage capacity at a facility.",
        {
            "facility_id": {"type": "integer", "description": "Storage facility ID"},
            "quantity_tonnes": {"type": "number", "description": "Quantity in tonnes"},
            "crop_name": {"type": "string", "description": "Crop to store"},
            "days": {"type": "integer", "description": "Number of days (default 14)"},
        },
        ["facility_id", "quantity_tonnes", "crop_name"],
    ),
    _client_tool(
        "find_transport",
        "Search available transport vehicles for produce delivery.",
        {"district": {"type": "string", "description": "District or service area"}},
    ),
    _client_tool(
        "book_transport",
        "Book a transport vehicle for pickup and delivery.",
        {
            "vehicle_id": {"type": "integer", "description": "Vehicle ID"},
            "pickup_location": {"type": "string", "description": "Pickup location"},
            "drop_location": {"type": "string", "description": "Drop/delivery location"},
            "distance_km": {"type": "number", "description": "Estimated distance in km (default 50)"},
        },
        ["vehicle_id", "pickup_location", "drop_location"],
    ),
    _client_tool("get_surplus", "List active urgent surplus produce alerts.", {}),
    _client_tool("get_govt_schemes", "List agricultural government schemes and MSP benchmarks.", {}),
    _client_tool("get_notifications", "Read the user's latest HarvestAI notifications.", {}),
    _client_tool(
        "ask_agronomy_ai",
        "Ask the HarvestAI assistant any crop, market, or platform question.",
        {"question": {"type": "string", "description": "Question to ask"}},
        ["question"],
    ),
]


@router.post("/retrain-agent")
async def retrain_agent(_: User = Depends(get_current_user)):
    """Push the complete HarvestAI system prompt and 19 client tools to the ElevenLabs Conversational AI agent."""
    if not settings.ELEVENLABS_AGENT_ID:
        raise HTTPException(status_code=503, detail="Add ELEVENLABS_AGENT_ID to enable voice agent training.")

    async with httpx.AsyncClient(timeout=30) as client:
        current = await client.get(f"{BASE_URL}/convai/agents/{settings.ELEVENLABS_AGENT_ID}", headers=_headers())
        if current.is_error:
            _raise_upstream_error(current)
        agent_data = current.json()
        existing_prompt = agent_data.get("conversation_config", {}).get("agent", {}).get("prompt", {})
        existing_tools = [t for t in existing_prompt.get("tools", []) if t.get("type") == "system"]

        patch_body = {
            "conversation_config": {
                "agent": {
                    "prompt": {
                        "prompt": HARVESTAI_AGENT_PROMPT,
                        "tools": existing_tools + HARVESTAI_CLIENT_TOOLS,
                    }
                }
            }
        }
        updated = await client.patch(
            f"{BASE_URL}/convai/agents/{settings.ELEVENLABS_AGENT_ID}",
            headers=_headers(),
            json=patch_body,
        )
        if updated.is_error:
            _raise_upstream_error(updated)

    return {
        "status": "retrained",
        "agent_id": settings.ELEVENLABS_AGENT_ID,
        "client_tools_count": len(HARVESTAI_CLIENT_TOOLS),
    }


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
