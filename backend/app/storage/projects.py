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
from app.models.diagnostics import AnalysisDiagnostics
from app.models.project import Project, ProjectSummary

PROJECT_FILE_NAME = "project.json"
DIAGNOSTICS_FILE_NAME = "analysis-diagnostics.json"


class AnalysisDiagnosticsWriteError(Exception):
    """Raised when an analysis diagnostics sidecar cannot be persisted."""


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
    def _json_text(payload: Project | AnalysisDiagnostics) -> str:
        return (
            json.dumps(
                payload.model_dump(mode="json", by_alias=True),
                indent=2,
                ensure_ascii=False,
            )
            + "\n"
        )

    @classmethod
    def _write_project_file(cls, directory: Path, project: Project) -> None:
        project_json = directory / PROJECT_FILE_NAME
        temp_json = directory / ".project.json.tmp"
        temp_json.write_text(cls._json_text(project), encoding="utf-8")
        os.replace(temp_json, project_json)

    @classmethod
    def _write_diagnostics_file(
        cls,
        directory: Path,
        diagnostics: AnalysisDiagnostics,
    ) -> None:
        diagnostics_json = directory / DIAGNOSTICS_FILE_NAME
        temp_json = directory / ".analysis-diagnostics.json.tmp"
        temp_json.write_text(cls._json_text(diagnostics), encoding="utf-8")
        os.replace(temp_json, diagnostics_json)

    def finalize_project(
        self,
        project: Project,
        staging: Path,
        diagnostics: AnalysisDiagnostics | None = None,
    ) -> None:
        self._write_project_file(staging, project)
        if diagnostics is not None:
            try:
                self._write_diagnostics_file(staging, diagnostics)
            except OSError:
                raise AnalysisDiagnosticsWriteError from None
        final_dir = self.projects_dir / project.id
        if final_dir.exists():
            raise FileExistsError(f"Project directory already exists: {project.id}")
        os.rename(staging, final_dir)

    @staticmethod
    def _restore_file(path: Path, content: bytes) -> None:
        temp = path.parent / f".{path.name}.rollback.tmp"
        try:
            temp.write_bytes(content)
            os.replace(temp, path)
        except OSError:
            try:
                path.write_bytes(content)
            except OSError:
                pass
        finally:
            temp.unlink(missing_ok=True)

    def _save_project_with_diagnostics(
        self,
        project_dir: Path,
        project: Project,
        diagnostics: AnalysisDiagnostics,
    ) -> None:
        project_json = project_dir / PROJECT_FILE_NAME
        diagnostics_json = project_dir / DIAGNOSTICS_FILE_NAME
        project_temp = project_dir / ".project.json.tmp"
        diagnostics_temp = project_dir / ".analysis-diagnostics.json.tmp"
        try:
            project_temp.write_text(self._json_text(project), encoding="utf-8")
            diagnostics_temp.write_text(self._json_text(diagnostics), encoding="utf-8")
            previous_project = project_json.read_bytes()
        except OSError:
            project_temp.unlink(missing_ok=True)
            diagnostics_temp.unlink(missing_ok=True)
            raise ApiError("INTERNAL_ERROR") from None
        try:
            os.replace(project_temp, project_json)
        except OSError:
            project_temp.unlink(missing_ok=True)
            diagnostics_temp.unlink(missing_ok=True)
            raise ApiError("INTERNAL_ERROR") from None
        try:
            os.replace(diagnostics_temp, diagnostics_json)
        except OSError:
            diagnostics_temp.unlink(missing_ok=True)
            self._restore_file(project_json, previous_project)
            raise ApiError("INTERNAL_ERROR") from None

    def save_project(
        self,
        project: Project,
        diagnostics: AnalysisDiagnostics | None = None,
    ) -> None:
        project_dir = self._project_dir(project.id)
        if not (project_dir / PROJECT_FILE_NAME).is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        if diagnostics is not None:
            self._save_project_with_diagnostics(project_dir, project, diagnostics)
            return
        try:
            self._write_project_file(project_dir, project)
        except OSError:
            raise ApiError("INTERNAL_ERROR") from None

    def delete_project(self, project_id: str) -> None:
        project_dir = self._project_dir(project_id)
        if not (project_dir / PROJECT_FILE_NAME).is_file():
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
        project_file = self._project_dir(project_id) / PROJECT_FILE_NAME
        if not project_file.is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        try:
            payload = json.loads(project_file.read_text(encoding="utf-8"))
            return Project.model_validate(payload)
        except (OSError, ValueError):
            raise ApiError("PROJECT_NOT_FOUND") from None

    def load_diagnostics(self, project_id: str) -> AnalysisDiagnostics:
        project_dir = self._project_dir(project_id)
        if not (project_dir / PROJECT_FILE_NAME).is_file():
            raise ApiError("PROJECT_NOT_FOUND")
        diagnostics_file = project_dir / DIAGNOSTICS_FILE_NAME
        if not diagnostics_file.is_file():
            raise ApiError("DIAGNOSTICS_NOT_FOUND")
        try:
            payload = json.loads(diagnostics_file.read_text(encoding="utf-8"))
            return AnalysisDiagnostics.model_validate(payload)
        except (OSError, ValueError):
            raise ApiError("DIAGNOSTICS_NOT_FOUND") from None

    def list_projects(self) -> list[Project]:
        projects: list[Project] = []
        if not self.projects_dir.is_dir():
            return projects
        for directory in self.projects_dir.iterdir():
            if not directory.is_dir() or directory.name.startswith("."):
                continue
            project_file = directory / PROJECT_FILE_NAME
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
