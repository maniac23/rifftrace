from __future__ import annotations

import json
import os
import shutil
import tempfile
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from app.errors import ApiError
from app.models.project import Project, ProjectSummary


class ProjectStore:
    """Local JSON project store with atomic directory finalization."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir.resolve()
        self.projects_dir = self.data_dir / "projects"
        self.tmp_dir = self.data_dir / ".tmp"
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self.tmp_dir.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def new_project_id() -> str:
        return f"proj_{uuid.uuid4().hex}"

    def temp_upload_path(self) -> Path:
        handle, name = tempfile.mkstemp(prefix="upload-", dir=self.tmp_dir)
        os.close(handle)
        return Path(name)

    @contextmanager
    def staging_directory(self, project_id: str) -> Iterator[Path]:
        staging = self.projects_dir / f".staging-{project_id}"
        if staging.exists():
            shutil.rmtree(staging)
        staging.mkdir(parents=True)
        try:
            yield staging
        finally:
            if staging.exists():
                shutil.rmtree(staging, ignore_errors=True)

    @staticmethod
    def _write_project_file(directory: Path, project: Project) -> None:
        project_json = directory / "project.json"
        temp_json = directory / ".project.json.tmp"
        temp_json.write_text(
            json.dumps(project.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        os.replace(temp_json, project_json)

    def finalize_project(self, project: Project, staging: Path) -> None:
        self._write_project_file(staging, project)
        final_dir = self.projects_dir / project.id
        if final_dir.exists():
            raise FileExistsError(f"Project directory already exists: {project.id}")
        os.rename(staging, final_dir)

    def save_project(self, project: Project) -> None:
        project_dir = self._project_dir(project.id)
        if not (project_dir / "project.json").is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        try:
            self._write_project_file(project_dir, project)
        except OSError:
            raise ApiError("INTERNAL_ERROR") from None

    def delete_project(self, project_id: str) -> None:
        project_dir = self._project_dir(project_id)
        if not (project_dir / "project.json").is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        try:
            shutil.rmtree(project_dir)
        except FileNotFoundError:
            raise ApiError("PROJECT_NOT_FOUND") from None
        except OSError:
            raise ApiError("INTERNAL_ERROR") from None

    def _project_dir(self, project_id: str) -> Path:
        if not project_id or "/" in project_id or "\\" in project_id or project_id.startswith("."):
            raise ApiError("PROJECT_NOT_FOUND")
        return self.projects_dir / project_id

    def audio_path(self, project_id: str, stored_file: str) -> Path:
        return self._project_dir(project_id) / stored_file

    def load_project(self, project_id: str) -> Project:
        project_file = self._project_dir(project_id) / "project.json"
        if not project_file.is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        try:
            payload = json.loads(project_file.read_text(encoding="utf-8"))
            return Project.model_validate(payload)
        except (OSError, ValueError):
            raise ApiError("PROJECT_NOT_FOUND") from None

    def list_projects(self) -> list[Project]:
        projects: list[Project] = []
        if not self.projects_dir.is_dir():
            return projects
        for directory in self.projects_dir.iterdir():
            if not directory.is_dir() or directory.name.startswith("."):
                continue
            project_file = directory / "project.json"
            if not project_file.is_file():
                continue
            try:
                projects.append(
                    Project.model_validate(json.loads(project_file.read_text(encoding="utf-8")))
                )
            except (OSError, ValueError):
                continue
        projects.sort(key=lambda project: (project.updatedAt, project.id), reverse=True)
        return projects

    @staticmethod
    def summarize(project: Project) -> ProjectSummary:
        suffix = Path(project.audio.originalFilename).suffix.lower().lstrip(".")
        return ProjectSummary(
            id=project.id,
            title=project.title,
            createdAt=project.createdAt,
            updatedAt=project.updatedAt,
            originalFilename=project.audio.originalFilename,
            format=suffix,
            durationSec=project.audio.durationSec,
            tempoBpm=project.tempo.bpm,
            tuningName=project.tuning.name,
            noteCount=len(project.notes),
        )
