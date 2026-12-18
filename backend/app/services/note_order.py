from __future__ import annotations

from app.models.project import Note


def note_order_key(note: Note) -> tuple[float, int, str]:
    return (note.startBeat, -note.pitch, note.id)
