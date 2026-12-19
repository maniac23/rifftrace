from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path

if __package__ in (None, ""):
    _BACKEND_ROOT = Path(__file__).resolve().parents[1]
    if str(_BACKEND_ROOT) not in sys.path:
        sys.path.insert(0, str(_BACKEND_ROOT))

from scripts.accuracy import (  # noqa: E402
    DEFAULT_FIXTURE_MANIFEST,
    EvaluationReport,
    FixtureValidationError,
    evaluate_manifest,
)


def format_text_report(report: EvaluationReport, *, include_details: bool = False) -> str:
    lines = [f"Fixture manifest: {report.manifest_path}"]
    for message in report.skipped:
        lines.append(f"SKIP: {message}")

    if not report.clips:
        lines.append(
            "SKIP: No usable guitar fixture clips were evaluated. "
            "See backend/tests/fixtures/guitar/README.md to add real clips."
        )
        return "\n".join(lines)

    lines.append("")
    lines.append(
        f"{'Clip':<24} {'Grid (expected/actual)':<24} "
        f"{'Note P':>8} {'Note R':>8} {'Note F1':>8} "
        f"{'Position':>10} {'Grid OK':>8}"
    )
    for clip in report.clips:
        grid_label = f"{clip.expected_grid}/{clip.actual_grid}"
        lines.append(
            f"{clip.clip_id:<24} {grid_label:<24} "
            f"{clip.metrics.precision:>8.3f} {clip.metrics.recall:>8.3f} "
            f"{clip.metrics.f1:>8.3f} {clip.metrics.position_accuracy:>10.3f} "
            f"{'yes' if clip.grid_correct else 'no':>8}"
        )

    lines.append("")
    aggregate = report.aggregate
    if aggregate is not None:
        lines.append(
            f"Aggregate ({aggregate.clip_count} clip(s)): "
            f"Note P={aggregate.precision:.3f} R={aggregate.recall:.3f} "
            f"F1={aggregate.f1:.3f}; "
            f"Position accuracy={aggregate.position_accuracy:.3f}; "
            f"Grid accuracy={aggregate.grid_accuracy:.3f} "
            f"({aggregate.grid_correct}/{aggregate.clip_count})"
        )
        lines.append(
            f"Counts: TP={aggregate.true_positives} FP={aggregate.false_positives} "
            f"FN={aggregate.false_negatives}; "
            f"Position exact={aggregate.position_correct}/{aggregate.position_matched}; "
            f"macro Note F1={aggregate.macro_f1:.3f}"
        )
        if aggregate.bootstrap is not None:
            bootstrap = aggregate.bootstrap
            lines.append(
                f"Bootstrap ({bootstrap.samples} samples) 95% CI: "
                f"Note P [{bootstrap.note_precision_ci95[0]:.3f}, "
                f"{bootstrap.note_precision_ci95[1]:.3f}]; "
                f"R [{bootstrap.note_recall_ci95[0]:.3f}, "
                f"{bootstrap.note_recall_ci95[1]:.3f}]; "
                f"F1 [{bootstrap.note_f1_ci95[0]:.3f}, "
                f"{bootstrap.note_f1_ci95[1]:.3f}]; "
                f"Position accuracy [{bootstrap.position_accuracy_ci95[0]:.3f}, "
                f"{bootstrap.position_accuracy_ci95[1]:.3f}]"
            )
    if include_details:
        lines.extend(_format_details(report))
    return "\n".join(lines)


def _format_details(report: EvaluationReport) -> list[str]:
    lines: list[str] = []
    for clip in report.clips:
        diagnostics = clip.diagnostics
        if diagnostics is None:
            continue
        lines.append("")
        lines.append(f"Diagnostics for {clip.clip_id}:")
        tolerances = ", ".join(
            f"±{item.tolerance_ms}ms F1={item.f1:.3f} (P={item.precision:.3f} R={item.recall:.3f})"
            for item in diagnostics.onset_tolerances
        )
        lines.append(f"  Onset tolerances: {tolerances}")
        lines.append(
            f"  Repeat recall: {diagnostics.repeat_matched}/{diagnostics.repeat_truth}; "
            f"duplicate-pitch truth: {diagnostics.duplicate_pitch_truth}; "
            f"harmonic FPs: {diagnostics.harmonic_false_positives} "
            f"(tail={diagnostics.tail_harmonic_false_positives}); "
            f"subharmonic FPs: {diagnostics.subharmonic_false_positives}"
        )
        if diagnostics.repeat_buckets:
            buckets = ", ".join(
                f"{bucket.label}={bucket.matched}/{bucket.truth}"
                for bucket in diagnostics.repeat_buckets
            )
            lines.append(f"  Repeat buckets: {buckets}")
        stages = diagnostics.stages
        lines.append(
            "  Stages: "
            f"raw={stages.raw_detected} refined={stages.after_onset_refinement} "
            f"harmonics={stages.harmonics_suppressed} merged={stages.merged_notes} "
            f"gate={stages.gate_removed} deduplicated={stages.after_deduplication} "
            f"capped={stages.after_note_cap} final={stages.final_detected_notes} "
            f"trimmed={stages.trimmed_notes} unpositioned={stages.unpositioned_notes}"
        )
        if stages.grid_candidates:
            candidates = ", ".join(
                f"{candidate.grid}={candidate.total_score:.4f}"
                f"{'*' if candidate.selected else ''} "
                f"(residual={candidate.mean_residual_beats:.4f}, "
                f"density={candidate.density_penalty:.4f}, "
                f"triplet={candidate.triplet_bias:.4f})"
                for candidate in stages.grid_candidates
            )
            lines.append(f"  Grid candidates (* selected): {candidates}")
        if diagnostics.position_oracle is not None:
            oracle = diagnostics.position_oracle
            lines.append(
                "  Position on perfect Notes (solver ceiling): "
                f"exact={oracle.solver_exact}/{oracle.truth_notes} "
                f"valid-alternatives={oracle.solver_valid_alternatives} "
                f"playable-alternatives={oracle.solver_playable_alternatives} "
                f"unpositioned={oracle.solver_unpositioned}; "
                f"matched predicted valid/playable alternatives="
                f"{diagnostics.position_valid_alternatives}/"
                f"{diagnostics.position_playable_alternatives}"
            )
        if diagnostics.confidence_calibration is not None:
            calibration = diagnostics.confidence_calibration
            lines.append(
                "  Confidence calibration: "
                f"notes={calibration.evaluated} ECE={calibration.ece:.3f} "
                f"Brier={calibration.brier:.3f}"
            )
        if diagnostics.false_negatives:
            lines.append("  False negatives:")
            for item in diagnostics.false_negatives:
                spacing = (
                    f"{item.previous_same_pitch_spacing_seconds:.3f}s"
                    if item.previous_same_pitch_spacing_seconds is not None
                    else "none"
                )
                onset_strength = (
                    f"{item.raw_onset_strength:.3f}"
                    if item.raw_onset_strength is not None
                    else "none"
                )
                frame_strength = (
                    f"{item.raw_frame_strength:.3f}"
                    if item.raw_frame_strength is not None
                    else "none"
                )
                lines.append(
                    f"    - pitch={item.pitch} start={item.start_seconds:.3f}s "
                    f"category={item.category} last-stage={item.last_matched_stage or 'none'} "
                    f"removed-by={item.removed_by or 'none'} "
                    f"prev-same-pitch={spacing} raw-onset={onset_strength} "
                    f"raw-frame={frame_strength}"
                )
        if diagnostics.false_positives:
            lines.append("  False positives:")
            for item in diagnostics.false_positives:
                related = (
                    f" related-pitch={item.related_pitch}" if item.related_pitch is not None else ""
                )
                ratio = (
                    f" parent-ratio={item.parent_confidence_ratio:.3f}"
                    if item.parent_confidence_ratio is not None
                    else ""
                )
                tail = " tail-harmonic" if item.while_parent_tail else ""
                lines.append(
                    f"    - pitch={item.pitch} start={item.start_seconds:.3f}s "
                    f"category={item.category}{related}{ratio}{tail}"
                )
    return lines


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Report-only guitar fixture accuracy evaluation: exact-pitch/onset note "
            "matching, exact Position (string, fret), and Rhythmic Grid accuracy."
        )
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_FIXTURE_MANIFEST,
        help="Path to the fixture manifest.json (default: tests/fixtures/guitar/manifest.json)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit machine-readable JSON instead of the text table",
    )
    parser.add_argument(
        "--details",
        action="store_true",
        help=(
            "Include diagnostics such as onset tolerances, stages, grid candidates, "
            "Position ceiling, calibration, and per-note FP/FN attribution"
        ),
    )
    parser.add_argument(
        "--allow-long-audio",
        action="store_true",
        help=(
            "Research mode: allow audio longer than 8 seconds while keeping the "
            "at-least-3-second minimum and mono 44.1 kHz 16-bit PCM validation"
        ),
    )
    args = parser.parse_args(argv)

    try:
        report = evaluate_manifest(args.manifest, allow_long_audio=args.allow_long_audio)
    except FixtureValidationError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(
            json.dumps(
                report.to_dict(include_details=args.details),
                indent=2,
                sort_keys=True,
            )
        )
    else:
        print(format_text_report(report, include_details=args.details))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
