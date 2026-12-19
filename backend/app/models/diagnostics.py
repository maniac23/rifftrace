from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from app.models.project import Grid
from app.services.analysis_pipeline import AnalysisPipelineConfig


class DiagnosticsModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class FlagCounts(DiagnosticsModel):
    low_confidence: int = Field(default=0, ge=0, alias="low-confidence")
    out_of_range: int = Field(default=0, ge=0, alias="out-of-range")
    string_overlap: int = Field(default=0, ge=0, alias="string-overlap")


class AnalysisCounts(DiagnosticsModel):
    rawDetected: int = Field(ge=0)
    afterOnsetRefinement: int = Field(ge=0)
    harmonicsSuppressed: int = Field(ge=0)
    mergedNotes: int = Field(ge=0)
    gateRemoved: int = Field(ge=0)
    finalDetectedNotes: int = Field(ge=0)
    trimmedNotes: int = Field(ge=0)
    unpositionedNotes: int = Field(ge=0)
    flagCounts: FlagCounts


class GridSelectionCandidate(DiagnosticsModel):
    grid: Grid
    meanResidualBeats: float = Field(ge=0)
    densityPenalty: float = Field(ge=0)
    tripletBias: float = Field(ge=0)
    totalScore: float = Field(ge=0)
    selected: bool


class GridSelectionDiagnostics(DiagnosticsModel):
    enabled: bool
    selectedGrid: Grid | None
    candidates: list[GridSelectionCandidate]


class AnalysisDiagnostics(DiagnosticsModel):
    generatedAt: str = Field(min_length=1)
    config: AnalysisPipelineConfig
    counts: AnalysisCounts
    gridSelection: GridSelectionDiagnostics
