from __future__ import annotations

import json

from app.models.project import Project


def export_project_json(project: Project) -> bytes:
    payload = project.model_dump(mode="json")
    return (json.dumps(payload, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
