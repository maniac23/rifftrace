from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import __version__
from app.api.practice_routes import router as practice_router
from app.api.routes import router
from app.data_dir import default_data_dir
from app.errors import error_response, install_exception_handlers
from app.local_serving import LocalRequestSecurityMiddleware, install_static_frontend
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
)
from app.services.practice_limits import DEFAULT_PRACTICE_LIMITS, PracticeLimits
from app.services.tempo import TempoDetector, detect_tempo
from app.services.transcription import BasicPitchTranscriber, Transcriber
from app.storage.practice import PracticeProjectStore
from app.storage.projects import ProjectStore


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
    static_dir: Path | str | None = None,
    api_token: str | None = None,
) -> FastAPI:
    resolved_data_dir = Path(data_dir or os.environ.get("RIFFTRACE_DATA_DIR") or default_data_dir())
    resolved_pipeline_config = pipeline_config or DEFAULT_PIPELINE_CONFIG
    resolved_limits = practice_limits or DEFAULT_PRACTICE_LIMITS
    raw_static_dir = (
        static_dir if static_dir is not None else os.environ.get("RIFFTRACE_STATIC_DIR")
    )
    resolved_static_dir = Path(raw_static_dir) if raw_static_dir else None
    raw_token = api_token if api_token is not None else os.environ.get("RIFFTRACE_API_TOKEN")
    resolved_token = raw_token or None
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
    app.state.static_dir = resolved_static_dir
    app.state.api_token = resolved_token

    app.add_middleware(PracticeRequestSizeMiddleware, limit=resolved_limits.max_request_bytes)
    if resolved_token is not None:
        app.add_middleware(LocalRequestSecurityMiddleware, api_token=resolved_token)
    else:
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
    install_static_frontend(app, static_dir=resolved_static_dir, token=resolved_token)
    return app


app = create_app()
