from __future__ import annotations

from fastapi import APIRouter

from app import __version__
from app.models.health import HealthResponse
from app.services.audio import ffmpeg_available

router = APIRouter(prefix="/api")


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        ffmpeg=ffmpeg_available(),
        version=__version__,
    )
