from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from itertools import product
from typing import TypeAlias

from app.models.project import FlagType, Note, Position, Tuning
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, SolverConfig
from app.services.bends import adjust_bend_for_duration
from app.services.note_order import note_order_key

PositionTuple: TypeAlias = tuple[int, int]
HandAnchor: TypeAlias = tuple[int, int]  # (string, fret)
ActivePosition: TypeAlias = tuple[int, int, int]  # (canonical rank, string, fret)
StateKey: TypeAlias = tuple[
    tuple[ActivePosition, ...],
    tuple[int, ...],
    HandAnchor | None,
    int,
]
PathValue: TypeAlias = tuple[int, float, tuple[PositionTuple, ...]]

_UNPOSITIONED: PositionTuple = (-1, -1)


@dataclass(frozen=True)
class _GroupAssignment:
    positions: tuple[PositionTuple | None, ...]
    preferred_cost: float
    anchor: HandAnchor | None


def calculate_hand_span(candidate_fret: int, overlapping_frets: Iterable[int]) -> int:
    fretted = [fret for fret in (candidate_fret, *overlapping_frets) if fret > 0]
    return max(fretted) - min(fretted) if len(fretted) >= 2 else 0


def is_low_confidence_note(note: Note, threshold: float) -> bool:
    return (
        note.source == "detected"
        and note.reviewStatus != "confirmed"
        and note.confidence is not None
        and note.confidence < threshold
    )


def _conflicting_ranks(
    notes: list[Note],
    ordered: list[int],
    positioned: dict[int, PositionTuple],
    locked_ranks: set[int],
) -> set[int]:
    flagged: set[int] = set()
    for rank, position in sorted(positioned.items()):
        note_is_locked = rank in locked_ranks
        for other_rank, other_position in positioned.items():
            if other_rank == rank or other_position[0] != position[0]:
                continue
            earlier_rank, later_rank = (
                (rank, other_rank) if rank < other_rank else (other_rank, rank)
            )
            earlier_start = notes[ordered[earlier_rank]].startBeat
            later_start = notes[ordered[later_rank]].startBeat
            # Positive-span overlaps are canonically trimmed to the later attack.
            if later_start > earlier_start:
                continue
            other_is_locked = other_rank in locked_ranks
            if note_is_locked:
                if other_is_locked and other_rank < rank:
                    flagged.add(rank)
                    break
            elif other_is_locked or other_rank < rank:
                flagged.add(rank)
                break
    return flagged


def _note_candidates(
    note: Note,
    tuning: Tuning,
    config: SolverConfig,
) -> list[PositionTuple | None]:
    if note.position is not None and note.position.locked:
        return [(note.position.string, note.position.fret)]

    candidates: set[PositionTuple] = set()
    for entry in tuning.strings:
        fret = note.pitch - entry.openPitch
        if 0 <= fret <= config.maxFret:
            candidates.add((entry.string, fret))
    if not candidates:
        return [None]
    return sorted(candidates)


def _group_assignments(
    options: list[list[PositionTuple | None]],
    config: SolverConfig,
) -> list[_GroupAssignment]:
    assignments: list[_GroupAssignment] = []
    for combination in product(*options):
        positions = tuple(combination)
        fretted = [position for position in positions if position is not None and position[1] > 0]
        anchor = min(fretted, key=lambda position: (position[1], -position[0])) if fretted else None
        preferred_cost = sum(
            max(0, position[1] - config.preferredZoneMaxFret) * config.zoneWeight
            for position in positions
            if position is not None and position[1] > 0
        )

        assignments.append(
            _GroupAssignment(
                positions=positions,
                preferred_cost=preferred_cost,
                anchor=anchor,
            )
        )
    return assignments


def solve_positions(
    notes: list[Note],
    tuning: Tuning,
    low_confidence_threshold: float,
    tempo_bpm: float = 120.0,
    solver_config: SolverConfig | None = None,
) -> list[Note]:
    if not notes:
        return []

    config = solver_config or DEFAULT_PIPELINE_CONFIG.solver
    ordered = sorted(range(len(notes)), key=lambda index: note_order_key(notes[index]))
    total_notes = len(ordered)

    window_beats = config.onsetWindowMs * tempo_bpm / 60_000.0
    groups: list[list[int]] = []
    current_group: list[int] = []
    group_start: float | None = None
    for rank, input_index in enumerate(ordered):
        start_beat = notes[input_index].startBeat
        if (
            current_group
            and group_start is not None
            and start_beat - group_start > window_beats + 1e-9
        ):
            groups.append(current_group)
            current_group = []
            group_start = None
        if not current_group:
            group_start = start_beat
        current_group.append(rank)
    if current_group:
        groups.append(current_group)

    locked_ranks = {
        rank
        for rank, input_index in enumerate(ordered)
        if notes[input_index].position is not None and notes[input_index].position.locked
    }
    initial_positions = tuple(_UNPOSITIONED for _ in range(total_notes))
    states: dict[StateKey, PathValue] = {
        ((), (), None, 0): (0, 0.0, initial_positions),
    }

    for group_index, group_ranks in enumerate(groups):
        next_group_start = (
            notes[ordered[groups[group_index + 1][0]]].startBeat
            if group_index + 1 < len(groups)
            else None
        )
        options = [_note_candidates(notes[ordered[rank]], tuning, config) for rank in group_ranks]
        assignments = _group_assignments(options, config)

        rank_start = group_ranks[0]
        rank_end = group_ranks[-1]
        next_states: dict[StateKey, PathValue] = {}

        for (
            active_records,
            previous_flagged,
            previous_anchor,
            previous_direction,
        ), (
            previous_conflicts,
            previous_cost,
            previous_positions,
        ) in states.items():
            for assignment in assignments:
                earliest_group_start_by_string: dict[int, float] = {}
                latest_group_start_by_string: dict[int, float] = {}
                for index, position in enumerate(assignment.positions):
                    if position is None:
                        continue
                    group_note = notes[ordered[group_ranks[index]]]
                    string = position[0]
                    previous_earliest = earliest_group_start_by_string.get(string)
                    if previous_earliest is None or group_note.startBeat < previous_earliest:
                        earliest_group_start_by_string[string] = group_note.startBeat
                    previous_latest = latest_group_start_by_string.get(string)
                    if previous_latest is None or group_note.startBeat > previous_latest:
                        latest_group_start_by_string[string] = group_note.startBeat
                active_frets: list[int] = []
                for active_rank, active_string, active_fret in active_records:
                    if active_fret <= 0:
                        continue
                    active_note = notes[ordered[active_rank]]
                    earliest = earliest_group_start_by_string.get(active_string)
                    if (
                        earliest is not None
                        and active_note.startBeat
                        < earliest
                        < active_note.startBeat + active_note.durationBeats
                    ):
                        continue
                    active_frets.append(active_fret)
                union_positions = {
                    active_rank: (active_string, active_fret)
                    for active_rank, active_string, active_fret in active_records
                }
                for index, position in enumerate(assignment.positions):
                    if position is not None:
                        union_positions[group_ranks[index]] = position
                flagged_now = _conflicting_ranks(
                    notes,
                    ordered,
                    union_positions,
                    locked_ranks,
                )
                previous_flagged_set = set(previous_flagged)
                new_flag_count = len(flagged_now - previous_flagged_set)
                all_flagged = flagged_now | previous_flagged_set

                transition_cost = 0.0
                new_direction = previous_direction
                if previous_anchor is not None and assignment.anchor is not None:
                    previous_fret = previous_anchor[1]
                    new_fret = assignment.anchor[1]
                    transition_cost = abs(new_fret - previous_fret) * config.fretWeight
                    transition_cost += (
                        abs(assignment.anchor[0] - previous_anchor[0]) * config.stringWeight
                    )
                    if new_fret != previous_fret:
                        direction = 1 if new_fret > previous_fret else -1
                        if previous_direction != 0 and direction != previous_direction:
                            transition_cost += config.zigzagWeight
                        new_direction = direction
                elif previous_anchor is None and assignment.anchor is not None:
                    new_direction = 0

                new_anchor = assignment.anchor if assignment.anchor is not None else previous_anchor

                fretted_frets = list(active_frets)
                fretted_frets.extend(
                    position[1]
                    for position in assignment.positions
                    if position is not None and position[1] > 0
                )
                span_cost = 0.0
                if fretted_frets:
                    span = calculate_hand_span(fretted_frets[0], fretted_frets[1:])
                    excess = span - config.handSpanLimit
                    if excess > 0:
                        span_cost = excess * config.spanWeight

                total_cost = round(
                    previous_cost + assignment.preferred_cost + transition_cost + span_cost,
                    9,
                )
                slot_positions = tuple(
                    position if position is not None else _UNPOSITIONED
                    for position in assignment.positions
                )
                positions = (
                    previous_positions[:rank_start]
                    + slot_positions
                    + previous_positions[rank_end + 1 :]
                )

                next_active: list[ActivePosition] = []
                if next_group_start is not None:
                    for active_rank, active_string, active_fret in active_records:
                        active_note = notes[ordered[active_rank]]
                        earliest = earliest_group_start_by_string.get(active_string)
                        if (
                            earliest is not None
                            and active_note.startBeat
                            < earliest
                            < active_note.startBeat + active_note.durationBeats
                        ):
                            continue
                        if active_note.startBeat + active_note.durationBeats > next_group_start:
                            next_active.append((active_rank, active_string, active_fret))
                    for index, position in enumerate(assignment.positions):
                        if position is None:
                            continue
                        rank = group_ranks[index]
                        note = notes[ordered[rank]]
                        latest = latest_group_start_by_string.get(position[0])
                        if latest is not None and latest > note.startBeat:
                            continue
                        if note.startBeat + note.durationBeats > next_group_start:
                            next_active.append((rank, position[0], position[1]))
                next_active.sort(key=lambda item: item[0])
                next_active_ranks = {rank for rank, _, _ in next_active}
                next_flagged = tuple(sorted(all_flagged & next_active_ranks))

                key: StateKey = (
                    tuple(next_active),
                    next_flagged,
                    new_anchor,
                    new_direction,
                )
                value: PathValue = (
                    previous_conflicts + new_flag_count,
                    total_cost,
                    positions,
                )
                existing = next_states.get(key)
                if existing is None or value < existing:
                    next_states[key] = value

        states = next_states

    best_positions = min(states.values(), key=lambda value: (value[0], value[1], value[2]))[2]

    string_by_rank = {
        rank: position[0]
        for rank, position in enumerate(best_positions)
        if position != _UNPOSITIONED
    }
    trimmed_end_by_rank = {
        rank: notes[input_index].startBeat + notes[input_index].durationBeats
        for rank, input_index in enumerate(ordered)
    }
    for earlier_rank, earlier_string in string_by_rank.items():
        earlier_start = notes[ordered[earlier_rank]].startBeat
        current_end = trimmed_end_by_rank[earlier_rank]
        for later_rank in range(earlier_rank + 1, total_notes):
            if string_by_rank.get(later_rank) != earlier_string:
                continue
            later_start = notes[ordered[later_rank]].startBeat
            if later_start <= earlier_start:
                continue
            if later_start < current_end:
                current_end = later_start
                trimmed_end_by_rank[earlier_rank] = current_end
    duration_by_input: dict[int, float] = {}
    for rank, input_index in enumerate(ordered):
        if rank not in string_by_rank:
            duration_by_input[input_index] = notes[input_index].durationBeats
        else:
            duration_by_input[input_index] = (
                trimmed_end_by_rank[rank] - notes[input_index].startBeat
            )

    position_by_input: dict[int, Position | None] = {}
    flags_by_input: dict[int, list[FlagType]] = {}
    final_positioned = {
        rank: position for rank, position in enumerate(best_positions) if position != _UNPOSITIONED
    }
    final_conflicts = _conflicting_ranks(notes, ordered, final_positioned, locked_ranks)
    for rank, input_index in enumerate(ordered):
        note = notes[input_index]
        position_tuple = best_positions[rank]
        flags: list[FlagType] = []
        if is_low_confidence_note(note, low_confidence_threshold):
            flags.append("low-confidence")

        if position_tuple == _UNPOSITIONED:
            position: Position | None = None
            flags.append("out-of-range")
        else:
            locked = rank in locked_ranks
            position = Position(string=position_tuple[0], fret=position_tuple[1], locked=locked)
            if rank in final_conflicts:
                flags.append("string-overlap")
        position_by_input[input_index] = position
        flags_by_input[input_index] = flags

    solved_notes: list[Note] = []
    for index, note in enumerate(notes):
        duration = duration_by_input[index]
        updates: dict[str, object] = {
            "position": position_by_input[index],
            "flags": flags_by_input[index],
        }
        if duration != note.durationBeats:
            updates["durationBeats"] = duration
            updates["bend"] = adjust_bend_for_duration(
                note.bend,
                note.durationBeats,
                duration,
            )
        solved_notes.append(note.model_copy(update=updates))
    return solved_notes
