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


def format_text_report(report: EvaluationReport) -> str:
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
            f"Position exact={aggregate.position_correct}/{aggregate.position_matched}"
        )
    return "\n".join(lines)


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
    args = parser.parse_args(argv)

    try:
        report = evaluate_manifest(args.manifest)
    except FixtureValidationError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        print(format_text_report(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
