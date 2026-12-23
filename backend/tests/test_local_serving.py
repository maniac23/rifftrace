from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

TOKEN = "test-launch-token-7f9a"
HOST = "127.0.0.1:4321"
ORIGIN = f"http://{HOST}"
TOKEN_HEADERS = {"X-RiffTrace-Token": TOKEN}


def build_static_bundle(tmp_path: Path) -> Path:
    static_dir = tmp_path / "static"
    (static_dir / "_nuxt").mkdir(parents=True)
    (static_dir / "font").mkdir()
    (static_dir / "worklets").mkdir()
    (static_dir / "index.html").write_text(
        "<!doctype html><html><head><title>RiffTrace</title></head>"
        '<body><div id="__nuxt"></div></body></html>',
        encoding="utf-8",
    )
    (static_dir / "_nuxt" / "entry.js").write_text("console.log('local asset')", encoding="utf-8")
    (static_dir / "font" / "Bravura.woff2").write_bytes(b"wOF2font")
    (static_dir / "worklets" / "safety-limiter.js").write_text(
        "registerProcessor()", encoding="utf-8"
    )
    return static_dir


@pytest.fixture
def production_client(tmp_path: Path, data_dir: Path, transcriber):
    static_dir = build_static_bundle(tmp_path)
    app = create_app(
        data_dir=data_dir,
        transcriber=transcriber,
        tempo_detector=lambda _wav_path: None,
        static_dir=static_dir,
        api_token=TOKEN,
    )
    with TestClient(app, base_url=ORIGIN) as client:
        yield client


def test_production_index_injects_token_only_into_same_origin_bootstrap(production_client):
    response = production_client.get("/")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert '<meta name="rifftrace-api-token" content="' + TOKEN + '">' in response.text
    assert response.text.count(TOKEN) == 1

    spa_response = production_client.get("/studio/project-1")
    assert spa_response.status_code == 200
    assert TOKEN in spa_response.text

    asset_response = production_client.get("/_nuxt/entry.js")
    assert asset_response.status_code == 200
    assert asset_response.text == "console.log('local asset')"
    assert TOKEN not in asset_response.text

    worklet_response = production_client.get("/worklets/safety-limiter.js")
    assert worklet_response.status_code == 200
    assert TOKEN not in worklet_response.text


def test_production_api_requires_valid_token_on_every_api_route(production_client):
    missing = production_client.get("/api/health")
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "AUTH_REQUIRED"
    assert TOKEN not in missing.text

    invalid = production_client.get("/api/health", headers={"X-RiffTrace-Token": "wrong"})
    assert invalid.status_code == 403
    assert invalid.json()["error"]["code"] == "INVALID_API_TOKEN"
    assert TOKEN not in invalid.text

    accepted = production_client.get("/api/health", headers=TOKEN_HEADERS)
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "ok"
    assert TOKEN not in accepted.text

    unknown_api = production_client.get("/api/does-not-exist", headers=TOKEN_HEADERS)
    assert unknown_api.status_code == 404
    assert unknown_api.json()["error"]["code"] == "API_ROUTE_NOT_FOUND"
    assert TOKEN not in unknown_api.text


@pytest.mark.parametrize(
    "host",
    [
        "evil.test",
        "127.0.0.1.evil.test",
        "localhost.evil.test:4321",
        "127.0.0.1:0",
        "127.0.0.1:70000",
        "127.0.0.1:not-a-port",
        "127.0.0.1:4321/path",
    ],
)
def test_production_rejects_untrusted_hosts_without_leaking_token(
    production_client,
    host,
):
    response = production_client.get("/", headers={"Host": host})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_HOST"
    assert TOKEN not in response.text

    api_response = production_client.get(
        "/api/health",
        headers={"Host": host, **TOKEN_HEADERS},
    )
    assert api_response.status_code == 400
    assert api_response.json()["error"]["code"] == "INVALID_HOST"
    assert TOKEN not in api_response.text


def test_production_accepts_loopback_hosts_with_and_without_ports(production_client):
    for host in ("127.0.0.1:4321", "localhost:4321", "127.0.0.1", "localhost"):
        response = production_client.get("/", headers={"Host": host})
        assert response.status_code == 200
        assert TOKEN in response.text


@pytest.mark.parametrize(
    "origin",
    [
        "http://evil.test",
        "http://127.0.0.1:9999",
        "https://127.0.0.1:4321",
        "null",
        "http://localhost:4321",
    ],
)
def test_production_rejects_cross_origin_requests_without_leaking_token(production_client, origin):
    static_response = production_client.get("/", headers={"Origin": origin})
    assert static_response.status_code == 403
    assert static_response.json()["error"]["code"] == "INVALID_ORIGIN"
    assert TOKEN not in static_response.text

    api_response = production_client.get(
        "/api/health",
        headers={"Origin": origin, **TOKEN_HEADERS},
    )
    assert api_response.status_code == 403
    assert api_response.json()["error"]["code"] == "INVALID_ORIGIN"
    assert TOKEN not in api_response.text


def test_production_requires_exact_origin_on_mutations(production_client):
    missing_origin = production_client.post(
        "/api/v2/midi/validate",
        headers=TOKEN_HEADERS,
    )
    assert missing_origin.status_code == 403
    assert missing_origin.json()["error"]["code"] == "INVALID_ORIGIN"

    validation = production_client.post(
        "/api/v2/midi/validate",
        headers={"Origin": ORIGIN, **TOKEN_HEADERS},
    )
    assert validation.status_code == 422
    assert validation.json()["error"]["code"] == "VALIDATION_ERROR"
    assert TOKEN not in validation.text

    missing_origin_create = production_client.post("/api/v2/projects", headers=TOKEN_HEADERS)
    assert missing_origin_create.status_code == 403
    assert missing_origin_create.json()["error"]["code"] == "INVALID_ORIGIN"


def test_production_missing_built_assets_are_deterministic_json_errors(production_client):
    for asset_path in (
        "/_nuxt/missing.js",
        "/font/missing.woff2",
        "/worklets/missing.js",
        "/missing.css",
    ):
        response = production_client.get(asset_path, headers={"Origin": ORIGIN})
        assert response.status_code == 404
        assert response.json() == {
            "error": {
                "code": "ASSET_NOT_FOUND",
                "message": "The requested built asset was not found.",
            }
        }
        assert TOKEN not in response.text


@pytest.mark.parametrize("static_dir", [None, "missing"])
def test_missing_built_bundle_returns_deterministic_503(
    tmp_path: Path,
    data_dir: Path,
    transcriber,
    static_dir,
):
    resolved_static = tmp_path / static_dir if static_dir is not None else None
    app = create_app(
        data_dir=data_dir,
        transcriber=transcriber,
        tempo_detector=lambda _wav_path: None,
        static_dir=resolved_static,
        api_token=TOKEN,
    )
    with TestClient(app, base_url=ORIGIN) as client:
        response = client.get("/")
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "FRONTEND_NOT_BUILT"
        assert TOKEN not in response.text

        asset_response = client.get("/_nuxt/entry.js")
        assert asset_response.status_code == 503
        assert asset_response.json()["error"]["code"] == "FRONTEND_NOT_BUILT"


def test_production_rejects_unsupported_static_methods_deterministically(production_client):
    response = production_client.post(
        "/library",
        headers={"Origin": ORIGIN, **TOKEN_HEADERS},
    )
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"


def test_production_known_api_route_with_unsupported_method_returns_405(production_client):
    response = production_client.post(
        "/api/health",
        headers={"Origin": ORIGIN, **TOKEN_HEADERS},
    )
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"
    assert TOKEN not in response.text

    unknown = production_client.post(
        "/api/does-not-exist",
        headers={"Origin": ORIGIN, **TOKEN_HEADERS},
    )
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "API_ROUTE_NOT_FOUND"
    assert TOKEN not in unknown.text


def test_dev_mode_opt_out_keeps_localhost_cors_and_tokenless_api(client):
    response = client.get(
        "/api/health",
        headers={"Origin": "http://127.0.0.1:9999"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:9999"

    preflight = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:3123",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "x-rifftrace-token",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == "http://localhost:3123"
    assert not re.search(r"rifftrace-api-token", response.text)
