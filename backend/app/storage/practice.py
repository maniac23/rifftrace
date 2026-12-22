from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import threading
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.errors import ApiError
from app.models.practice import (
    TAB_FILE_EXTENSIONS,
    Alignment,
    Manifest,
    ManifestFile,
    PracticeProject,
    PracticeProjectSummary,
)
from app.services.practice_limits import (
    DEFAULT_PRACTICE_LIMITS,
    PracticeLimits,
    validate_json_limits,
)

PROJECT_FILE_NAME = "project.json"
SOURCE_AUDIO_FILE_NAME = "source.wav"
PROJECT_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
BACKUP_DIR_PATTERN = re.compile(r"^\.backup-([A-Za-z0-9][A-Za-z0-9_-]{0,127})-[0-9a-f]{32}$")
logger = logging.getLogger(__name__)


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def next_iso_timestamp(previous: str) -> str:
    now = datetime.now(UTC)
    try:
        previous_time = datetime.fromisoformat(previous.replace("Z", "+00:00"))
    except ValueError:
        previous_time = None
    if previous_time is not None and now <= previous_time:
        now = previous_time + timedelta(milliseconds=1)
    return now.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_project_id() -> str:
    return f"proj_{uuid.uuid4().hex}"


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def tab_snapshot_name(original_filename: str) -> str:
    suffix = Path(original_filename).suffix.lower()
    if suffix not in TAB_FILE_EXTENSIONS:
        raise ApiError(
            "VALIDATION_ERROR",
            details=["Tab filename must end in .mid, .midi, .gp, .gp3, .gp4, .gp5, or .gpx."],
        )
    return f"tab-source{suffix}"


def build_manifest(
    source_wav: bytes,
    tab_bytes: bytes,
    tab_filename: str,
) -> Manifest:
    return Manifest(
        schemaVersion=2,
        files={
            SOURCE_AUDIO_FILE_NAME: ManifestFile(
                sha256=sha256_bytes(source_wav),
                sizeBytes=len(source_wav),
            ),
            tab_filename: ManifestFile(
                sha256=sha256_bytes(tab_bytes),
                sizeBytes=len(tab_bytes),
            ),
        },
    )


class PracticeProjectStore:
    """Atomic local v2 Practice Project bundle store."""

    def __init__(
        self,
        data_dir: Path,
        limits: PracticeLimits = DEFAULT_PRACTICE_LIMITS,
    ) -> None:
        self.data_dir = data_dir.resolve()
        self.projects_dir = self.data_dir / "projects"
        self.tmp_dir = self.data_dir / ".tmp"
        self.limits = limits
        self._locks_guard = threading.Lock()
        self._project_locks: dict[str, threading.RLock] = {}
        try:
            self.projects_dir.mkdir(parents=True, exist_ok=True)
            self.tmp_dir.mkdir(parents=True, exist_ok=True)
            self._recover_interrupted_swaps()
        except OSError:
            raise ApiError("STORAGE_ERROR") from None

    def _lock_for(self, project_id: str) -> threading.RLock:
        if not PROJECT_ID_PATTERN.fullmatch(project_id):
            raise ApiError("PROJECT_NOT_FOUND")
        with self._locks_guard:
            lock = self._project_locks.get(project_id)
            if lock is None:
                lock = threading.RLock()
                self._project_locks[project_id] = lock
            return lock

    def _recover_interrupted_swaps(self) -> None:
        for entry in self.projects_dir.iterdir():
            if entry.is_symlink() or not entry.is_dir():
                continue
            if entry.name.startswith(".staging-"):
                shutil.rmtree(entry, ignore_errors=True)
                continue
            match = BACKUP_DIR_PATTERN.fullmatch(entry.name)
            if match is None:
                continue
            final_dir = self.projects_dir / match.group(1)
            if final_dir.exists():
                shutil.rmtree(entry, ignore_errors=True)
            else:
                os.rename(entry, final_dir)

    def _project_dir(self, project_id: str) -> Path:
        if not PROJECT_ID_PATTERN.fullmatch(project_id):
            raise ApiError("PROJECT_NOT_FOUND")
        candidate = self.projects_dir / project_id
        try:
            resolved = candidate.resolve()
        except OSError:
            raise ApiError("PROJECT_NOT_FOUND") from None
        if resolved.parent != self.projects_dir or candidate.is_symlink():
            raise ApiError("PROJECT_NOT_FOUND")
        return candidate

    @staticmethod
    def _has_tab_snapshot(directory: Path) -> bool:
        return any((directory / f"tab-source{suffix}").is_file() for suffix in TAB_FILE_EXTENSIONS)

    def create_project(
        self,
        project: PracticeProject,
        source_wav: bytes,
        tab_bytes: bytes,
    ) -> PracticeProject:
        self._validate_bundle_limits(project, source_wav, tab_bytes)
        self._verify_manifest_payloads(project, source_wav, tab_bytes)
        final_dir = self._project_dir(project.id)
        staging = self.projects_dir / f".staging-{project.id}"
        tab_name = tab_snapshot_name(project.importedTab.originalFilename)
        with self._lock_for(project.id):
            if final_dir.exists():
                raise ApiError("STORAGE_ERROR", details=["Project directory already exists."])
            self._cleanup_staging(staging)
            try:
                self._write_staging_bundle(staging, project, source_wav, tab_bytes, tab_name)
                if final_dir.exists():
                    raise FileExistsError("Project directory already exists.")
                os.rename(staging, final_dir)
            except Exception as exc:
                self._cleanup_staging(staging)
                if isinstance(exc, ApiError):
                    raise
                raise ApiError("STORAGE_ERROR") from None
            return project

    def _verify_manifest_payloads(
        self,
        project: PracticeProject,
        source_wav: bytes,
        tab_bytes: bytes,
    ) -> None:
        tab_name = tab_snapshot_name(project.importedTab.originalFilename)
        if set(project.manifest.files) != {SOURCE_AUDIO_FILE_NAME, tab_name}:
            raise ApiError("VALIDATION_ERROR", details=["Manifest files do not match bundle."])
        source_entry = project.manifest.files[SOURCE_AUDIO_FILE_NAME]
        tab_entry = project.manifest.files[tab_name]
        if source_entry.sha256 != sha256_bytes(source_wav) or source_entry.sizeBytes != len(
            source_wav
        ):
            raise ApiError("HASH_MISMATCH", details=["source.wav does not match manifest."])
        if tab_entry.sha256 != sha256_bytes(tab_bytes) or tab_entry.sizeBytes != len(tab_bytes):
            raise ApiError("HASH_MISMATCH", details=["Tab snapshot does not match manifest."])

    def _write_staging_bundle(
        self,
        staging: Path,
        project: PracticeProject,
        source_wav: bytes,
        tab_bytes: bytes,
        tab_name: str,
    ) -> None:
        staging.mkdir(parents=True, exist_ok=False)
        (staging / SOURCE_AUDIO_FILE_NAME).write_bytes(source_wav)
        (staging / tab_name).write_bytes(tab_bytes)
        (staging / PROJECT_FILE_NAME).write_text(self._project_json(project), encoding="utf-8")

    def _validate_bundle_limits(
        self,
        project: PracticeProject,
        source_wav: bytes,
        tab_bytes: bytes,
    ) -> None:
        if len(source_wav) > self.limits.max_source_audio_bytes:
            raise ApiError("REQUEST_TOO_LARGE", details=["Normalized Source Audio is too large."])
        if len(tab_bytes) > self.limits.max_tab_bytes:
            raise ApiError("REQUEST_TOO_LARGE", details=["Tab snapshot is too large."])
        project_json_bytes = len(self._project_json(project).encode("utf-8"))
        if len(source_wav) + len(tab_bytes) + project_json_bytes > self.limits.max_bundle_bytes:
            raise ApiError("REQUEST_TOO_LARGE", details=["Project bundle is too large."])
        if project.sourceAudio.sizeBytes != len(source_wav):
            raise ApiError("VALIDATION_ERROR", details=["Source Audio size does not match bundle."])
        if project.sourceAudio.originalSizeBytes > self.limits.max_audio_upload_bytes:
            raise ApiError(
                "AUDIO_TOO_LARGE",
                f"Audio files must be {self.limits.max_audio_upload_bytes} bytes or smaller.",
            )
        if len(project.importedTab.measures) > self.limits.max_measures:
            raise ApiError(
                "VALIDATION_ERROR",
                details=[f"Tab exceeds {self.limits.max_measures} measures."],
            )
        if len(project.importedTab.tracks) > self.limits.max_tracks:
            raise ApiError(
                "VALIDATION_ERROR",
                details=[f"Tab exceeds {self.limits.max_tracks} tracks."],
            )
        note_count = sum(len(track.notes) for track in project.importedTab.tracks)
        if note_count > self.limits.max_notes:
            raise ApiError(
                "VALIDATION_ERROR",
                details=[f"Tab exceeds {self.limits.max_notes} notes."],
            )

    def replace_project(
        self,
        project_id: str,
        project: PracticeProject,
        source_wav: bytes,
        tab_bytes: bytes,
        *,
        expected_anchor_revision: int,
        expected_updated_at: str,
    ) -> PracticeProject:
        if project.id != project_id:
            raise ApiError("VALIDATION_ERROR", details=["Project id does not match directory."])
        with self._lock_for(project_id):
            final_dir = self._project_dir(project_id)
            current = self.load_project(project_id)
            if (
                current.alignment.anchorRevision != expected_anchor_revision
                or current.updatedAt != expected_updated_at
            ):
                raise ApiError(
                    "ALIGNMENT_CONFLICT",
                    details=["Project changed while replacement was being prepared; retry."],
                )
            self._validate_bundle_limits(project, source_wav, tab_bytes)
            self._verify_manifest_payloads(project, source_wav, tab_bytes)

            tab_name = tab_snapshot_name(project.importedTab.originalFilename)
            staging = self.projects_dir / f".staging-{project_id}-{uuid.uuid4().hex}"
            backup = self.projects_dir / f".backup-{project_id}-{uuid.uuid4().hex}"
            moved_aside = False
            try:
                self._write_staging_bundle(staging, project, source_wav, tab_bytes, tab_name)
                os.rename(final_dir, backup)
                moved_aside = True
                os.rename(staging, final_dir)
            except Exception as exc:
                if moved_aside:
                    self._restore_previous_bundle(final_dir, backup)
                self._cleanup_staging(staging)
                if isinstance(exc, ApiError):
                    raise
                raise ApiError("STORAGE_ERROR") from None
            self._remove_backup_directory(backup)
            return project

    def _restore_previous_bundle(self, final_dir: Path, backup: Path) -> None:
        def is_restored() -> bool:
            return final_dir.is_dir() and (final_dir / PROJECT_FILE_NAME).is_file()

        if is_restored():
            self._remove_backup_directory(backup)
            return
        if not backup.is_dir():
            return

        for move in (os.replace, os.rename):
            try:
                move(backup, final_dir)
            except OSError:
                pass
            if is_restored():
                self._remove_backup_directory(backup)
                return

        try:
            shutil.copytree(backup, final_dir, dirs_exist_ok=True)
        except OSError as exc:
            logger.error("Fallback bundle copy failed for %s: %s", final_dir, exc)
        if is_restored():
            self._remove_backup_directory(backup)
            return

        raise ApiError(
            "STORAGE_ERROR",
            "Replacement failed and the previous bundle could not be restored automatically.",
            details=[f"Backup bundle retained at {backup.name}."],
        )

    def _restore_orphan_backup(self, project_id: str, directory: Path) -> None:
        candidates = sorted(
            entry
            for entry in self.projects_dir.glob(f".backup-{project_id}-*")
            if entry.is_dir() and not entry.is_symlink() and (entry / PROJECT_FILE_NAME).is_file()
        )
        if candidates and not directory.exists():
            candidate = candidates[0]
            try:
                os.rename(candidate, directory)
            except OSError:
                try:
                    shutil.copytree(candidate, directory, dirs_exist_ok=True)
                except OSError:
                    return
        for entry in self.projects_dir.glob(f".backup-{project_id}-*"):
            if entry.is_dir() and not entry.is_symlink():
                self._remove_backup_directory(entry)

    @staticmethod
    def _remove_backup_directory(backup: Path) -> None:
        try:
            if backup.exists():
                shutil.rmtree(backup)
        except OSError as exc:
            logger.warning("Could not remove backup directory %s: %s", backup, exc)

    def read_tab_bytes(self, project: PracticeProject) -> bytes:
        with self._lock_for(project.id):
            directory = self._project_dir(project.id)
            path = directory / tab_snapshot_name(project.importedTab.originalFilename)
            try:
                return path.read_bytes()
            except OSError:
                raise ApiError("STORAGE_ERROR") from None

    def read_source_wav(self, project: PracticeProject) -> bytes:
        with self._lock_for(project.id):
            directory = self._project_dir(project.id)
            path = directory / SOURCE_AUDIO_FILE_NAME
            try:
                return path.read_bytes()
            except OSError:
                raise ApiError("STORAGE_ERROR") from None

    @staticmethod
    def _cleanup_staging(staging: Path) -> None:
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)

    @staticmethod
    def _project_json(project: PracticeProject) -> str:
        return (
            json.dumps(
                project.model_dump(mode="json", by_alias=True),
                indent=2,
                ensure_ascii=False,
            )
            + "\n"
        )

    def load_project(self, project_id: str) -> PracticeProject:
        with self._lock_for(project_id):
            directory = self._project_dir(project_id)
            if not directory.exists():
                self._restore_orphan_backup(project_id, directory)
            if not directory.is_dir():
                raise ApiError("PROJECT_NOT_FOUND")
            project_file = directory / PROJECT_FILE_NAME
            if not project_file.is_file():
                raise ApiError("PROJECT_NOT_FOUND")
            try:
                raw = project_file.read_text(encoding="utf-8")
                payload = json.loads(raw)
            except (OSError, ValueError):
                raise ApiError("PROJECT_NOT_FOUND") from None
            if not isinstance(payload, dict):
                raise ApiError("PROJECT_NOT_FOUND")
            schema_version = payload.get("schemaVersion")
            if (
                isinstance(schema_version, int)
                and not isinstance(schema_version, bool)
                and schema_version > 2
            ):
                raise ApiError(
                    "UNSUPPORTED_SCHEMA",
                    details=[
                        f"Project schemaVersion {schema_version} is newer than supported version 2."
                    ],
                )
            if schema_version != 2 or not self._has_tab_snapshot(directory):
                raise ApiError("PROJECT_NOT_FOUND")
            try:
                validate_json_limits(payload, self.limits)
                project = PracticeProject.model_validate(payload)
            except (ValueError, TypeError) as exc:
                raise ApiError("VALIDATION_ERROR", details=[str(exc)]) from None
            if project.id != project_id:
                raise ApiError("VALIDATION_ERROR", details=["Project id does not match directory."])
            self._verify_bundle(directory, project)
            return project

    def _verify_bundle(self, directory: Path, project: PracticeProject) -> None:
        tab_name = tab_snapshot_name(project.importedTab.originalFilename)
        expected = {SOURCE_AUDIO_FILE_NAME, tab_name}
        if set(project.manifest.files) != expected:
            raise ApiError("VALIDATION_ERROR", details=["Manifest files do not match bundle."])
        total = 0
        for name, entry in project.manifest.files.items():
            path = directory / name
            if not path.is_file() or path.is_symlink():
                raise ApiError("HASH_MISMATCH", details=[f"Missing bundle file: {name}"])
            try:
                content = path.read_bytes()
            except OSError:
                raise ApiError("STORAGE_ERROR") from None
            total += len(content)
            if len(content) != entry.sizeBytes or sha256_bytes(content) != entry.sha256:
                raise ApiError("HASH_MISMATCH", details=[f"Hash mismatch for {name}"])
        if total > self.limits.max_bundle_bytes:
            raise ApiError("REQUEST_TOO_LARGE", details=["Project bundle is too large."])
        project_file = directory / PROJECT_FILE_NAME
        try:
            total += project_file.stat().st_size
        except OSError:
            raise ApiError("PROJECT_NOT_FOUND") from None
        if total > self.limits.max_bundle_bytes:
            raise ApiError("REQUEST_TOO_LARGE", details=["Project bundle is too large."])

    def list_projects(self) -> list[PracticeProject]:
        projects: list[PracticeProject] = []
        if not self.projects_dir.is_dir():
            return projects
        try:
            directories = list(self.projects_dir.iterdir())
        except OSError:
            raise ApiError("STORAGE_ERROR") from None
        for directory in directories:
            if not directory.is_dir() or directory.name.startswith("."):
                continue
            if directory.is_symlink():
                continue
            if not self._has_tab_snapshot(directory):
                continue
            try:
                projects.append(self.load_project(directory.name))
            except ApiError:
                continue
        projects.sort(key=lambda project: (project.updatedAt, project.id), reverse=True)
        return projects

    def _write_project(self, project_id: str, project: PracticeProject) -> None:
        directory = self._project_dir(project_id)
        project_file = directory / PROJECT_FILE_NAME
        temp_file = directory / ".project.json.tmp"
        try:
            temp_file.write_text(self._project_json(project), encoding="utf-8")
            os.replace(temp_file, project_file)
        except OSError:
            temp_file.unlink(missing_ok=True)
            raise ApiError("STORAGE_ERROR") from None

    def rename_project(self, project_id: str, name: str) -> PracticeProject:
        with self._lock_for(project_id):
            project = self.load_project(project_id)
            updated = project.model_copy(
                update={"name": name.strip(), "updatedAt": next_iso_timestamp(project.updatedAt)}
            )
            validated = PracticeProject.model_validate(updated.model_dump(mode="json"))
            self._write_project(project_id, validated)
            return validated

    def update_alignment(
        self,
        project_id: str,
        expected_anchor_revision: int,
        alignment: Alignment,
    ) -> PracticeProject:
        with self._lock_for(project_id):
            project = self.load_project(project_id)
            if project.alignment.anchorRevision != expected_anchor_revision:
                raise ApiError(
                    "ALIGNMENT_CONFLICT",
                    details=[
                        f"Expected anchorRevision {expected_anchor_revision}, "
                        f"found {project.alignment.anchorRevision}."
                    ],
                )
            if alignment.anchorRevision < expected_anchor_revision:
                raise ApiError(
                    "VALIDATION_ERROR",
                    details=[
                        f"alignment.anchorRevision must be at least {expected_anchor_revision}."
                    ],
                )
            next_revision = max(alignment.anchorRevision, expected_anchor_revision + 1)
            updated_alignment = alignment.model_copy(update={"anchorRevision": next_revision})
            updated = project.model_copy(
                update={
                    "alignment": updated_alignment,
                    "updatedAt": next_iso_timestamp(project.updatedAt),
                }
            )
            try:
                validated = PracticeProject.model_validate(updated.model_dump(mode="json"))
            except ValueError as exc:
                raise ApiError("VALIDATION_ERROR", details=[str(exc)]) from None
            self._write_project(project_id, validated)
            return validated

    def delete_project(self, project_id: str) -> None:
        with self._lock_for(project_id):
            directory = self._project_dir(project_id)
            if not directory.is_dir():
                raise ApiError("PROJECT_NOT_FOUND")
            project_file = directory / PROJECT_FILE_NAME
            if not project_file.is_file():
                raise ApiError("PROJECT_NOT_FOUND")
            try:
                payload = json.loads(project_file.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raise ApiError("PROJECT_NOT_FOUND") from None
            if not isinstance(payload, dict):
                raise ApiError("PROJECT_NOT_FOUND")
            schema_version = payload.get("schemaVersion")
            if (
                isinstance(schema_version, int)
                and not isinstance(schema_version, bool)
                and schema_version > 2
            ):
                raise ApiError(
                    "UNSUPPORTED_SCHEMA",
                    details=[
                        f"Project schemaVersion {schema_version} is newer than supported version 2."
                    ],
                )
            if schema_version != 2 or not self._has_tab_snapshot(directory):
                raise ApiError("PROJECT_NOT_FOUND")
            try:
                self.load_project(project_id)
            except ApiError as exc:
                if exc.code == "UNSUPPORTED_SCHEMA":
                    raise
                raise ApiError("PROJECT_NOT_FOUND") from None
            try:
                shutil.rmtree(directory)
            except FileNotFoundError:
                raise ApiError("PROJECT_NOT_FOUND") from None
            except OSError:
                raise ApiError("STORAGE_ERROR") from None

    def audio_path(self, project_id: str) -> Path:
        self.load_project(project_id)
        return self._project_dir(project_id) / SOURCE_AUDIO_FILE_NAME

    @staticmethod
    def summarize(project: PracticeProject) -> PracticeProjectSummary:
        active_track = next(
            (
                track
                for track in project.importedTab.tracks
                if track.id == project.importedTab.activeTrackId
            ),
            project.importedTab.tracks[0],
        )
        note_count = sum(len(track.notes) for track in project.importedTab.tracks)
        return PracticeProjectSummary(
            id=project.id,
            name=project.name,
            createdAt=project.createdAt,
            updatedAt=project.updatedAt,
            audioDurationSec=project.sourceAudio.durationSec,
            audioOriginalFilename=project.sourceAudio.originalFilename,
            tabFormat=project.importedTab.sourceFormat,
            tabTitle=project.importedTab.title,
            measureCount=len(project.importedTab.measures),
            noteCount=note_count,
            tuningName=active_track.tuning.name,
        )
