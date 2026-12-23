from __future__ import annotations

import json
import os
import re
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit

from app import launcher

ROOT_DIR = Path(__file__).resolve().parents[2]
LAUNCHER_SCRIPT = ROOT_DIR / "scripts" / "rifftrace"
BACKEND_DIR = ROOT_DIR / "backend"


def wait_for(predicate, *, timeout: float = 30.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.1)
    raise AssertionError("Timed out waiting for launcher state")


def read_lock_payload(lock_path: Path) -> dict | None:
    try:
        raw = lock_path.read_text(encoding="utf-8")
        payload = json.loads(raw)
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def fetch(url: str, headers: dict[str, str] | None = None) -> tuple[int, str]:
    request = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=3.0) as response:
            return response.status, response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8")


def make_static_bundle(tmp_path: Path) -> Path:
    static_dir = tmp_path / "static"
    (static_dir / "_nuxt").mkdir(parents=True)
    (static_dir / "index.html").write_text(
        "<!doctype html><html><head></head><body>local practice</body></html>",
        encoding="utf-8",
    )
    (static_dir / "_nuxt" / "entry.js").write_text("window.__local = true", encoding="utf-8")
    return static_dir


def start_launcher(*, data_dir: Path, static_dir: Path) -> subprocess.Popen[str]:
    env = os.environ.copy()
    env.pop("RIFFTRACE_API_TOKEN", None)
    env.pop("RIFFTRACE_STATIC_DIR", None)
    env.pop("NUXT_PUBLIC_API_BASE", None)
    return subprocess.Popen(
        [
            str(LAUNCHER_SCRIPT),
            "--no-build",
            "--no-browser",
            "--data-dir",
            str(data_dir),
            "--static-dir",
            str(static_dir),
        ],
        cwd=ROOT_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def stop_launcher(process: subprocess.Popen[str], *, sig: int = signal.SIGINT) -> int:
    if process.poll() is None:
        process.send_signal(sig)
    try:
        return process.wait(timeout=15.0)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5.0)
        raise


def assert_port_closed(url: str) -> None:
    parsed = urlsplit(url)
    assert parsed.port is not None
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        assert sock.connect_ex(("127.0.0.1", parsed.port)) != 0


def test_loopback_url_validation_rejects_non_launcher_targets():
    assert launcher.is_loopback_instance_url("http://127.0.0.1:4321")
    assert not launcher.is_loopback_instance_url("http://evil.test:4321")
    assert not launcher.is_loopback_instance_url("http://localhost:4321")
    assert not launcher.is_loopback_instance_url("https://127.0.0.1:4321")
    assert not launcher.is_loopback_instance_url("http://127.0.0.1:4321/other")
    assert not launcher.is_loopback_instance_url("http://user@127.0.0.1:4321")


def test_build_frontend_runs_generate_without_dev_api_base_override(tmp_path, monkeypatch):
    captured: dict[str, object] = {}

    def fake_run(command, **kwargs):
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(launcher, "FRONTEND_DIR", tmp_path)
    monkeypatch.setattr(launcher.subprocess, "run", fake_run)
    monkeypatch.setenv("NUXT_PUBLIC_API_BASE", "http://127.0.0.1:8123")

    launcher.build_frontend()

    assert captured["command"] == ["pnpm", "generate"]
    assert captured["cwd"] == tmp_path
    build_env = captured["env"]
    assert isinstance(build_env, dict)
    assert "NUXT_PUBLIC_API_BASE" not in build_env


def test_no_build_missing_bundle_fails_without_leaving_a_lock(tmp_path):
    data_dir = tmp_path / "data"
    env = os.environ.copy()
    env.pop("RIFFTRACE_API_TOKEN", None)
    result = subprocess.run(
        [
            str(LAUNCHER_SCRIPT),
            "--no-build",
            "--no-browser",
            "--data-dir",
            str(data_dir),
            "--static-dir",
            str(tmp_path / "missing-static"),
        ],
        cwd=ROOT_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=30.0,
    )

    assert result.returncode == 1
    assert "missing" in result.stderr.lower()
    assert not (data_dir / launcher.LOCK_FILENAME).exists()


def test_launcher_owns_lock_token_server_and_cleans_up_on_interrupt(tmp_path):
    data_dir = tmp_path / "data"
    static_dir = make_static_bundle(tmp_path)
    lock_path = data_dir / launcher.LOCK_FILENAME
    data_dir.mkdir(parents=True)
    lock_path.write_text(
        json.dumps({"url": "http://127.0.0.1:9", "pid": 999999}),
        encoding="utf-8",
    )

    process = start_launcher(data_dir=data_dir, static_dir=static_dir)
    try:
        payload = wait_for(
            lambda: (
                current
                if (current := read_lock_payload(lock_path)) is not None
                and current.get("url") != "http://127.0.0.1:9"
                else None
            )
        )
        assert payload is not None
        url = payload["url"]
        assert isinstance(url, str)
        assert launcher.is_loopback_instance_url(url)
        assert isinstance(payload["pid"], int)
        assert payload["pid"] > 0

        status, bootstrap = fetch(f"{url}/")
        assert status == 200
        match = re.search(r'<meta name="rifftrace-api-token" content="([^"]+)">', bootstrap)
        assert match is not None
        token = match.group(1)
        assert token

        unauth_status, _ = fetch(f"{url}/api/health")
        assert unauth_status == 401
        auth_status, health_body = fetch(
            f"{url}/api/health",
            headers={"X-RiffTrace-Token": token},
        )
        assert auth_status == 200
        assert json.loads(health_body)["status"] == "ok"

        status, asset_body = fetch(f"{url}/_nuxt/entry.js")
        assert status == 200
        assert asset_body == "window.__local = true"

        second = subprocess.run(
            [
                str(LAUNCHER_SCRIPT),
                "--no-build",
                "--no-browser",
                "--data-dir",
                str(data_dir),
                "--static-dir",
                str(static_dir),
            ],
            cwd=ROOT_DIR,
            capture_output=True,
            text=True,
            timeout=30.0,
        )
        assert second.returncode == 0
        assert f"already running at {url}" in second.stdout
        assert read_lock_payload(lock_path) == payload

        exit_code = stop_launcher(process)
        assert exit_code == 0
        assert not lock_path.exists()
        assert_port_closed(url)
    finally:
        if process.poll() is None:
            process.kill()
        process.wait(timeout=5.0)


def test_launcher_cleans_up_on_sigterm(tmp_path):
    data_dir = tmp_path / "term-data"
    static_dir = make_static_bundle(tmp_path)
    lock_path = data_dir / launcher.LOCK_FILENAME

    process = start_launcher(data_dir=data_dir, static_dir=static_dir)
    try:
        payload = wait_for(lambda: read_lock_payload(lock_path))
        assert payload is not None
        url = payload["url"]
        assert isinstance(url, str)

        exit_code = stop_launcher(process, sig=signal.SIGTERM)
        assert exit_code == 0
        assert not lock_path.exists()
        assert_port_closed(url)
    finally:
        if process.poll() is None:
            process.kill()
        process.wait(timeout=5.0)


def test_launcher_main_reports_launcher_errors(tmp_path, monkeypatch, capsys):
    def fail_wait(_lock):
        raise launcher.LauncherError("bad")

    monkeypatch.setattr(launcher, "install_signal_handlers", lambda: None)
    monkeypatch.setattr(launcher, "_wait_for_running_instance", fail_wait)

    assert launcher.main(["--no-build", "--no-browser", "--data-dir", str(tmp_path)]) == 1
    assert "rifftrace: bad" in capsys.readouterr().err


def test_launcher_module_entrypoint_help_runs():
    result = subprocess.run(
        [sys.executable, "-m", "app.launcher", "--help"],
        cwd=BACKEND_DIR,
        capture_output=True,
        text=True,
        timeout=15.0,
    )
    assert result.returncode == 0
    assert "--no-build" in result.stdout
    assert "--no-browser" in result.stdout
