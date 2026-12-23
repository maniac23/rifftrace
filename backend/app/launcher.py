from __future__ import annotations

import argparse
import errno
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from types import FrameType
from urllib.parse import urlsplit

from app.data_dir import default_data_dir

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
FRONTEND_DIR = ROOT_DIR / "frontend"
DEFAULT_STATIC_DIR = FRONTEND_DIR / ".output" / "public"
LOCK_FILENAME = "launcher.lock"
API_TOKEN_HEADER = "X-RiffTrace-Token"
HEALTH_TIMEOUT_SECONDS = 60.0
EXISTING_INSTANCE_WAIT_SECONDS = 15.0

try:
    import fcntl
except ImportError:  # pragma: no cover - exercised on Windows
    fcntl = None

try:
    import msvcrt
except ImportError:  # pragma: no cover - exercised on POSIX
    msvcrt = None


class LauncherError(RuntimeError):
    pass


class InstanceLock:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._fd: int | None = None

    def acquire(self) -> bool:
        if self._fd is not None:
            return True
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.path, os.O_RDWR | os.O_CREAT, 0o600)
        try:
            _try_lock(fd)
        except OSError as exc:
            os.close(fd)
            if exc.errno in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                return False
            raise
        self._fd = fd
        self.clear()
        return True

    def clear(self) -> None:
        if self._fd is None:
            return
        os.lseek(self._fd, 0, os.SEEK_SET)
        os.ftruncate(self._fd, 0)
        os.fsync(self._fd)

    def write_url(self, url: str) -> None:
        if self._fd is None:
            raise LauncherError("Cannot write the instance lock without holding it.")
        payload = json.dumps({"url": url, "pid": os.getpid()}).encode("utf-8")
        os.lseek(self._fd, 0, os.SEEK_SET)
        os.ftruncate(self._fd, 0)
        os.write(self._fd, payload)
        os.fsync(self._fd)

    def read_url(self) -> str | None:
        try:
            raw = self.path.read_text(encoding="utf-8")
        except OSError:
            return None
        if not raw.strip():
            return None
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            return None
        url = payload.get("url") if isinstance(payload, dict) else None
        return url if isinstance(url, str) else None

    def release(self, *, remove: bool = True) -> None:
        if self._fd is None:
            return
        if remove:
            try:
                self.path.unlink()
            except FileNotFoundError:
                pass
        try:
            _unlock(self._fd)
        finally:
            os.close(self._fd)
            self._fd = None


def _try_lock(fd: int) -> None:
    if fcntl is not None:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return
    if msvcrt is not None:  # pragma: no cover - exercised on Windows
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        return
    raise OSError(errno.ENOSYS, "No file locking implementation is available.")


def _unlock(fd: int) -> None:
    if fcntl is not None:
        fcntl.flock(fd, fcntl.LOCK_UN)
        return
    if msvcrt is not None:  # pragma: no cover - exercised on Windows
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)


def resolve_data_dir(data_dir: str | None) -> Path:
    raw = data_dir or os.environ.get("RIFFTRACE_DATA_DIR")
    return Path(raw).expanduser().resolve() if raw else default_data_dir().expanduser().resolve()


def resolve_static_dir(static_dir: str | None) -> Path:
    raw = static_dir or os.environ.get("RIFFTRACE_STATIC_DIR")
    return Path(raw).expanduser().resolve() if raw else DEFAULT_STATIC_DIR


def reserve_loopback_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def is_loopback_instance_url(url: str) -> bool:
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError:
        return False
    return (
        parsed.scheme == "http"
        and parsed.hostname == "127.0.0.1"
        and port is not None
        and 1 <= port <= 65535
        and parsed.username is None
        and parsed.password is None
        and parsed.path in ("", "/")
        and not parsed.query
        and not parsed.fragment
    )


def is_instance_healthy(url: str) -> bool:
    try:
        with urllib.request.urlopen(f"{url}/", timeout=1.0) as response:
            return response.status == 200
    except (OSError, urllib.error.URLError):
        return False


def is_api_healthy(url: str, token: str) -> bool:
    request = urllib.request.Request(
        f"{url}/api/health",
        headers={API_TOKEN_HEADER: token},
    )
    try:
        with urllib.request.urlopen(request, timeout=1.0) as response:
            return response.status == 200
    except (OSError, urllib.error.URLError):
        return False


def build_frontend() -> None:
    env = os.environ.copy()
    env.pop("NUXT_PUBLIC_API_BASE", None)
    try:
        result = subprocess.run(["pnpm", "generate"], cwd=FRONTEND_DIR, env=env, check=False)
    except FileNotFoundError as exc:
        raise LauncherError("pnpm is required to build the Practice app.") from exc
    if result.returncode != 0:
        raise LauncherError(f"The frontend build failed with exit code {result.returncode}.")


def ensure_static_bundle(static_dir: Path) -> None:
    if not (static_dir / "index.html").is_file():
        raise LauncherError(
            f"The static frontend bundle is missing at {static_dir}. "
            "Run without --no-build to generate it."
        )


def open_in_browser(url: str) -> None:
    try:
        opened = webbrowser.open(url, new=2)
    except webbrowser.Error:
        opened = False
    if not opened:
        print(f"Open {url} in your browser.", flush=True)


def stop_process(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=5.0)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5.0)


def start_frontend_server(
    *, port: int, data_dir: Path, static_dir: Path, token: str
) -> subprocess.Popen[bytes]:
    env = os.environ.copy()
    env["RIFFTRACE_DATA_DIR"] = str(data_dir)
    env["RIFFTRACE_STATIC_DIR"] = str(static_dir)
    env["RIFFTRACE_API_TOKEN"] = token
    command = [
        sys.executable,
        "-m",
        "uvicorn",
        "app.main:app",
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--log-level",
        "warning",
    ]
    if os.name == "posix":
        return subprocess.Popen(
            command,
            cwd=BACKEND_DIR,
            env=env,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )
    return subprocess.Popen(
        command,
        cwd=BACKEND_DIR,
        env=env,
        stdin=subprocess.DEVNULL,
    )


def wait_for_server(process: subprocess.Popen[bytes], url: str, token: str) -> None:
    deadline = time.monotonic() + HEALTH_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        exit_code = process.poll()
        if exit_code is not None:
            raise LauncherError(
                f"The local server exited before becoming healthy (exit code {exit_code})."
            )
        if is_api_healthy(url, token):
            return
        time.sleep(0.1)
    raise LauncherError("The local server did not become healthy in time.")


def _raise_keyboard_interrupt(_signum: int, _frame: FrameType | None) -> None:
    raise KeyboardInterrupt


def install_signal_handlers() -> None:
    signal.signal(signal.SIGINT, _raise_keyboard_interrupt)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _raise_keyboard_interrupt)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, _raise_keyboard_interrupt)


def _wait_for_running_instance(lock: InstanceLock) -> tuple[bool, str | None]:
    deadline = time.monotonic() + EXISTING_INSTANCE_WAIT_SECONDS
    while True:
        if lock.acquire():
            return True, None
        existing_url = lock.read_url()
        if (
            existing_url
            and is_loopback_instance_url(existing_url)
            and is_instance_healthy(existing_url)
        ):
            return False, existing_url
        if time.monotonic() >= deadline:
            raise LauncherError(
                "Another RiffTrace launcher is holding the data-directory lock "
                "but no healthy instance became available."
            )
        time.sleep(0.1)


def run_launcher(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data_dir)
    static_dir = resolve_static_dir(args.static_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    lock = InstanceLock(data_dir / LOCK_FILENAME)
    process: subprocess.Popen[bytes] | None = None
    try:
        acquired, existing_url = _wait_for_running_instance(lock)
        if not acquired:
            assert existing_url is not None
            print(f"RiffTrace is already running at {existing_url}", flush=True)
            if not args.no_browser:
                open_in_browser(existing_url)
            return 0

        if not args.no_build:
            build_frontend()
        ensure_static_bundle(static_dir)

        token = secrets.token_urlsafe(32)
        port = reserve_loopback_port()
        url = f"http://127.0.0.1:{port}"
        process = start_frontend_server(
            port=port,
            data_dir=data_dir,
            static_dir=static_dir,
            token=token,
        )
        wait_for_server(process, url, token)
        lock.write_url(url)
        print(f"RiffTrace is running at {url}", flush=True)
        print("Press Ctrl-C to stop.", flush=True)
        if not args.no_browser:
            open_in_browser(url)
        while True:
            exit_code = process.poll()
            if exit_code is not None:
                raise LauncherError(
                    f"The local server exited unexpectedly (exit code {exit_code})."
                )
            time.sleep(0.2)
    except KeyboardInterrupt:
        return 0
    except LauncherError as exc:
        print(f"rifftrace: {exc}", file=sys.stderr, flush=True)
        return 1
    finally:
        if process is not None:
            stop_process(process)
        lock.release()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rifftrace",
        description="Launch the local RiffTrace Practice app in your browser.",
    )
    parser.add_argument(
        "--no-build",
        action="store_true",
        help="Reuse the existing static frontend bundle instead of running pnpm generate.",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not open the default browser automatically.",
    )
    parser.add_argument(
        "--data-dir",
        help=(
            "Use this data directory instead of RIFFTRACE_DATA_DIR or the default "
            "app data directory."
        ),
    )
    parser.add_argument(
        "--static-dir",
        help="Serve this built frontend bundle instead of frontend/.output/public.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    install_signal_handlers()
    return run_launcher(args)


if __name__ == "__main__":
    raise SystemExit(main())
