from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import __version__
from app.api.practice_routes import router as practice_router
from app.api.routes import router
from app.errors import error_response, install_exception_handlers
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
)
from app.services.practice_limits import DEFAULT_PRACTICE_LIMITS, PracticeLimits
from app.services.tempo import TempoDetector, detect_tempo
from app.services.transcription import BasicPitchTranscriber, Transcriber
from app.storage.practice import PracticeProjectStore
from app.storage.projects import ProjectStore


def default_data_dir() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "RiffTrace"
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA")
        base = Path(appdata) if appdata else Path.home() / "AppData" / "Roaming"
        return base / "RiffTrace"
    xdg_data_home = os.environ.get("XDG_DATA_HOME")
    base = Path(xdg_data_home) if xdg_data_home else Path.home() / ".local" / "share"
    return base / "rifftrace"


class PracticeRequestSizeMiddleware:
    def __init__(self, app: ASGIApp, *, limit: int) -> None:
        self.app = app
        self.limit = limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not str(scope.get("path", "")).startswith("/api/v2"):
            await self.app(scope, receive, send)
            return
        headers = {key.lower(): value for key, value in scope.get("headers", [])}
        content_length = headers.get(b"content-length")
        if content_length is not None:
            try:
                if int(content_length) > self.limit:
                    await self._too_large(scope, receive, send)
                    return
            except ValueError:
                pass
        body = bytearray()
        while True:
            message: Message = await receive()
            if message["type"] != "http.request":
                break
            body.extend(message.get("body", b""))
            if len(body) > self.limit:
                await self._too_large(scope, receive, send)
                return
            if not message.get("more_body", False):
                break
        body_bytes = bytes(body)
        replayed = False

        async def replay_receive() -> Message:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body_bytes, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)

    async def _too_large(self, scope: Scope, receive: Receive, send: Send) -> None:
        response = error_response(
            413,
            "REQUEST_TOO_LARGE",
            details=[f"Limit: {self.limit} bytes."],
        )
        await response(scope, receive, send)


def create_app(
    *,
    data_dir: Path | str | None = None,
    tempo_detector: TempoDetector | None = None,
    transcriber: Transcriber | None = None,
    pipeline_config: AnalysisPipelineConfig | None = None,
    practice_limits: PracticeLimits | None = None,
) -> FastAPI:
    resolved_data_dir = Path(data_dir or os.environ.get("RIFFTRACE_DATA_DIR") or default_data_dir())
    resolved_pipeline_config = pipeline_config or DEFAULT_PIPELINE_CONFIG
    resolved_limits = practice_limits or DEFAULT_PRACTICE_LIMITS
    # Browser review drafts and reports can exceed Starlette's 1 MB part default.
    # Bound text parts by the same request-size cap enforced by the middleware.
    app = FastAPI(
        title="RiffTrace",
        version=__version__,
        form_limits={"max_part_size": resolved_limits.max_request_bytes},
    )
    app.state.store = ProjectStore(resolved_data_dir)
    app.state.practice_limits = resolved_limits
    app.state.practice_store = PracticeProjectStore(resolved_data_dir, resolved_limits)
    app.state.tempo_detector = tempo_detector or detect_tempo
    app.state.pipeline_config = resolved_pipeline_config
    app.state.transcriber = transcriber or BasicPitchTranscriber(resolved_pipeline_config)

    app.add_middleware(PracticeRequestSizeMiddleware, limit=resolved_limits.max_request_bytes)
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )
    install_exception_handlers(app)
    app.include_router(router)
    app.include_router(practice_router)
    return app


app = create_app()
