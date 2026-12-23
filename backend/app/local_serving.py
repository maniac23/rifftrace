from __future__ import annotations

import hmac
import html
import mimetypes
import re
from pathlib import Path
from typing import TypeAlias

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from app.errors import error_response

API_TOKEN_HEADER = "x-rifftrace-token"
API_TOKEN_META_NAME = "rifftrace-api-token"
LOOPBACK_HOST_PATTERN = re.compile(r"^(127\.0\.0\.1|localhost)(?::([0-9]{1,5}))?$")
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
NO_STORE_HEADERS = {"Cache-Control": "no-store"}
STATIC_MEDIA_TYPES: dict[str, str] = {
    ".css": "text/css",
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json",
    ".mjs": "text/javascript",
    ".otf": "font/otf",
    ".sf2": "application/octet-stream",
    ".wasm": "application/wasm",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}
ASSET_PREFIXES = frozenset({"_nuxt", "font", "soundfont", "worklets"})

HeaderValue: TypeAlias = str | None


class LocalRequestSecurityMiddleware:
    def __init__(self, app: ASGIApp, *, api_token: str) -> None:
        self.app = app
        self.api_token = api_token

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = list(scope.get("headers", ()))
        host_values = _header_values(headers, b"host")
        host = host_values[0] if len(host_values) == 1 else None
        if host is None or not is_loopback_host(host):
            await self._reject(scope, receive, send, 400, "INVALID_HOST")
            return

        origin_values = _header_values(headers, b"origin")
        method = str(scope.get("method", "GET")).upper()
        if len(origin_values) > 1:
            await self._reject(scope, receive, send, 403, "INVALID_ORIGIN")
            return
        origin = origin_values[0] if origin_values else None
        if origin is not None:
            if origin.lower() != f"http://{host.lower()}":
                await self._reject(scope, receive, send, 403, "INVALID_ORIGIN")
                return
        elif method not in SAFE_METHODS:
            await self._reject(scope, receive, send, 403, "INVALID_ORIGIN")
            return

        path = str(scope.get("path", ""))
        if path == "/api" or path.startswith("/api/"):
            token_values = _header_values(headers, API_TOKEN_HEADER.encode("ascii"))
            if not token_values:
                await self._reject(scope, receive, send, 401, "AUTH_REQUIRED")
                return
            if len(token_values) != 1 or not hmac.compare_digest(
                token_values[0].encode("utf-8"), self.api_token.encode("utf-8")
            ):
                await self._reject(scope, receive, send, 403, "INVALID_API_TOKEN")
                return

        await self.app(scope, receive, send)

    async def _reject(
        self,
        scope: Scope,
        receive: Receive,
        send: Send,
        status_code: int,
        code: str,
    ) -> None:
        response = error_response(status_code, code)
        await response(scope, receive, send)


def _header_values(headers: list[tuple[bytes, bytes]], name: bytes) -> list[str]:
    return [value.decode("latin-1") for key, value in headers if key.lower() == name]


def is_loopback_host(host: HeaderValue) -> bool:
    if host is None:
        return False
    match = LOOPBACK_HOST_PATTERN.fullmatch(host)
    if match is None:
        return False
    port = match.group(2)
    return port is None or 1 <= int(port) <= 65535


def inject_bootstrap_token(document: str, token: str | None) -> str:
    if not token:
        return document
    meta = f'<meta name="{API_TOKEN_META_NAME}" content="{html.escape(token, quote=True)}">'
    head_close = document.find("</head>")
    if head_close == -1:
        return f"{meta}{document}"
    return f"{document[:head_close]}{meta}{document[head_close:]}"


def render_index_document(index_path: Path, token: str | None) -> str:
    document = index_path.read_text(encoding="utf-8")
    return inject_bootstrap_token(document, token)


def _html_response(
    document: str,
    *,
    status_code: int = 200,
    is_head: bool = False,
) -> Response:
    headers = {**NO_STORE_HEADERS, "X-Content-Type-Options": "nosniff"}
    if is_head:
        return Response(
            status_code=status_code,
            media_type="text/html; charset=utf-8",
            headers=headers,
        )
    return Response(
        content=document,
        status_code=status_code,
        media_type="text/html; charset=utf-8",
        headers=headers,
    )


def _is_asset_request(full_path: str) -> bool:
    parts = [part for part in full_path.split("/") if part]
    if not parts:
        return False
    if parts[0] in ASSET_PREFIXES:
        return True
    return bool(Path(parts[-1]).suffix)


def _api_path_exists(app: FastAPI, path: str) -> bool:
    pending = list(app.routes)
    while pending:
        route = pending.pop()
        original_router = getattr(route, "original_router", None)
        if original_router is not None:
            pending.extend(getattr(original_router, "routes", ()))
            continue
        if getattr(route, "path", None) == "/{full_path:path}":
            continue
        path_regex = getattr(route, "path_regex", None)
        if path_regex is not None and path_regex.match(path):
            return True
    return False


def _media_type_for(path: Path) -> str | None:
    explicit = STATIC_MEDIA_TYPES.get(path.suffix.lower())
    if explicit is not None:
        return explicit
    guessed, _encoding = mimetypes.guess_type(path.name)
    return guessed


def install_static_frontend(app: FastAPI, *, static_dir: Path | None, token: str | None) -> None:
    root = static_dir.resolve() if static_dir is not None else None

    @app.api_route(
        "/{full_path:path}",
        methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        include_in_schema=False,
    )
    async def serve_frontend(request: Request, full_path: str = "") -> Response:
        path = request.url.path
        if path == "/api" or path.startswith("/api/"):
            if _api_path_exists(request.app, path):
                return error_response(405, "METHOD_NOT_ALLOWED")
            return error_response(404, "API_ROUTE_NOT_FOUND")
        if request.method not in ("GET", "HEAD"):
            return error_response(405, "METHOD_NOT_ALLOWED")

        is_head = request.method == "HEAD"
        index_path = root / "index.html" if root is not None else None
        if root is None or index_path is None or not index_path.is_file():
            return error_response(503, "FRONTEND_NOT_BUILT")

        requested = (root / full_path).resolve() if full_path else index_path
        try:
            relative = requested.relative_to(root)
        except ValueError:
            return error_response(404, "ASSET_NOT_FOUND")

        if requested.is_file():
            if relative.as_posix() == "index.html" or requested.suffix.lower() == ".html":
                return _html_response(
                    render_index_document(requested, token),
                    is_head=is_head,
                )
            return FileResponse(
                requested,
                media_type=_media_type_for(requested),
                headers={"X-Content-Type-Options": "nosniff"},
            )

        if full_path and _is_asset_request(full_path):
            return error_response(404, "ASSET_NOT_FOUND")
        return _html_response(render_index_document(index_path, token), is_head=is_head)
