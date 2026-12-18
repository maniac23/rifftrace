from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.routes import router
from app.errors import install_exception_handlers
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
)
from app.services.tempo import TempoDetector, detect_tempo
from app.services.transcription import BasicPitchTranscriber, Transcriber
from app.storage.projects import ProjectStore

_DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def create_app(
    *,
    data_dir: Path | str | None = None,
    tempo_detector: TempoDetector | None = None,
    transcriber: Transcriber | None = None,
    pipeline_config: AnalysisPipelineConfig | None = None,
) -> FastAPI:
    resolved_data_dir = Path(data_dir or os.environ.get("RIFFTRACE_DATA_DIR") or _DEFAULT_DATA_DIR)
    resolved_pipeline_config = pipeline_config or DEFAULT_PIPELINE_CONFIG
    app = FastAPI(title="RiffTrace", version=__version__)
    app.state.store = ProjectStore(resolved_data_dir)
    app.state.tempo_detector = tempo_detector or detect_tempo
    app.state.pipeline_config = resolved_pipeline_config
    app.state.transcriber = transcriber or BasicPitchTranscriber(resolved_pipeline_config)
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
    return app


app = create_app()
