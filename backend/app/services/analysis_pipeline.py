from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class PipelineModel(BaseModel):
    pass


class FilterConfig(PipelineModel):
    lowHz: float = Field(default=60.0, gt=0)
    highHz: float = Field(default=5000.0, gt=0)
    order: int = Field(default=4, ge=1)

    @model_validator(mode="after")
    def validate_band(self) -> FilterConfig:
        if self.lowHz >= self.highHz:
            raise ValueError("filter lowHz must be less than highHz")
        return self


class HpssConfig(PipelineModel):
    margin: float = Field(default=1.0, ge=0)
    kernelSize: int = Field(default=31, ge=1)


class BasicPitchConfig(PipelineModel):
    minimumFrequency: float = Field(default=60.0, gt=0)
    maximumFrequency: float = Field(default=5000.0, gt=0)

    @model_validator(mode="after")
    def validate_frequencies(self) -> BasicPitchConfig:
        if self.minimumFrequency >= self.maximumFrequency:
            raise ValueError("basic pitch minimumFrequency must be less than maximumFrequency")
        return self


class OnsetRefinementConfig(PipelineModel):
    toleranceMs: float = Field(default=40.0, ge=0)


class HarmonicSuppressionConfig(PipelineModel):
    windowMs: float = Field(default=75.0, ge=0)
    intervalSemitones: list[int] = Field(
        default_factory=lambda: [12, 19, 24, 28, 31, 34, 36],
        min_length=1,
    )
    maxConfidenceRatio: float = Field(default=0.85, ge=0, le=1)


class MergingConfig(PipelineModel):
    gapMs: float = Field(default=30.0, ge=0)
    semitoneWindow: int = Field(default=1, ge=0)


class ConfidenceGateConfig(PipelineModel):
    ratio: float = Field(default=0.70, ge=0)
    absoluteFloor: float = Field(default=0.10, ge=0, le=1)


class BendSimplificationConfig(PipelineModel):
    deadbandSemitones: float = Field(default=0.5, ge=0, le=12)
    toleranceSemitones: float = Field(default=0.25, ge=0, le=12)
    maxPoints: int = Field(default=16, ge=2)


GRID_SELECTION_DENSITY_WEIGHT = 0.04
GRID_SELECTION_TRIPLET_BIAS = 0.015


class GridSelectionConfig(PipelineModel):
    densityPenalty: float = Field(default=GRID_SELECTION_DENSITY_WEIGHT, ge=0)
    tripletBias: float = Field(default=GRID_SELECTION_TRIPLET_BIAS, ge=0)


class SolverConfig(PipelineModel):
    onsetWindowMs: float = Field(default=30.0, ge=0)
    maxFret: int = Field(default=24, ge=0, le=24)
    fretWeight: float = Field(default=1.0, ge=0)
    stringWeight: float = Field(default=0.5, ge=0)
    preferredZoneMaxFret: int = Field(default=9, ge=0, le=24)
    zoneWeight: float = Field(default=0.25, ge=0)
    handSpanLimit: int = Field(default=4, ge=0)
    spanWeight: float = Field(default=12.0, ge=0)
    zigzagWeight: float = Field(default=0.5, ge=0)


class AnalysisPipelineConfig(PipelineModel):
    filter: FilterConfig = Field(default_factory=FilterConfig)
    hpss: HpssConfig = Field(default_factory=HpssConfig)
    basicPitch: BasicPitchConfig = Field(default_factory=BasicPitchConfig)
    onsetRefinement: OnsetRefinementConfig = Field(default_factory=OnsetRefinementConfig)
    harmonicSuppression: HarmonicSuppressionConfig = Field(
        default_factory=HarmonicSuppressionConfig
    )
    merging: MergingConfig = Field(default_factory=MergingConfig)
    confidenceGate: ConfidenceGateConfig = Field(default_factory=ConfidenceGateConfig)
    gridSelection: GridSelectionConfig = Field(default_factory=GridSelectionConfig)
    bendSimplification: BendSimplificationConfig = Field(default_factory=BendSimplificationConfig)
    solver: SolverConfig = Field(default_factory=SolverConfig)


DEFAULT_PIPELINE_CONFIG = AnalysisPipelineConfig()
