from __future__ import annotations

from typing import Literal

from app.models.shared import ApiModel


class HealthResponse(ApiModel):
    status: Literal["ok"] = "ok"
    ffmpeg: bool
    version: str
