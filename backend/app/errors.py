from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

ERROR_STATUS_CODES: dict[str, int] = {
    "INVALID_AUDIO": 400,
    "AUDIO_TOO_LARGE": 413,
    "AUDIO_TOO_LONG": 413,
    "PROJECT_NOT_FOUND": 404,
    "NOTE_NOT_FOUND": 404,
    "DIAGNOSTICS_NOT_FOUND": 404,
    "VALIDATION_ERROR": 422,
    "IMPORT_PARSE_ERROR": 422,
    "IMPORT_LIMIT_EXCEEDED": 422,
    "UNSUPPORTED_SCHEMA": 422,
    "HASH_MISMATCH": 409,
    "ALIGNMENT_CONFLICT": 409,
    "CONFIRMATION_REQUIRED": 409,
    "REPORT_REQUIRED": 409,
    "ACTIVE_TRACK_REQUIRED": 422,
    "REQUEST_TOO_LARGE": 413,
    "METHOD_NOT_ALLOWED": 405,
    "INVALID_HOST": 400,
    "INVALID_ORIGIN": 403,
    "AUTH_REQUIRED": 401,
    "INVALID_API_TOKEN": 403,
    "API_ROUTE_NOT_FOUND": 404,
    "ASSET_NOT_FOUND": 404,
    "FRONTEND_NOT_BUILT": 503,
    "STORAGE_ERROR": 500,
    "ANALYSIS_FAILED": 500,
    "INTERNAL_ERROR": 500,
}

ERROR_MESSAGES: dict[str, str] = {
    "INVALID_AUDIO": "The audio file is unsupported, empty, corrupted, or cannot be decoded.",
    "AUDIO_TOO_LARGE": "Audio files must be 25 MB or smaller.",
    "AUDIO_TOO_LONG": "Audio must be 60 seconds or shorter.",
    "PROJECT_NOT_FOUND": "Project not found.",
    "NOTE_NOT_FOUND": "Note not found.",
    "DIAGNOSTICS_NOT_FOUND": "Analysis diagnostics not found.",
    "VALIDATION_ERROR": "Invalid project settings.",
    "IMPORT_PARSE_ERROR": "The import file could not be parsed.",
    "IMPORT_LIMIT_EXCEEDED": "The import exceeds the configured project limits.",
    "UNSUPPORTED_SCHEMA": "This project uses a newer schema version that this app cannot read.",
    "HASH_MISMATCH": "The file hash does not match the original import.",
    "ALIGNMENT_CONFLICT": "The Sync Map changed elsewhere. Reload the project and try again.",
    "CONFIRMATION_REQUIRED": "The import requires explicit confirmation before it can be saved.",
    "REPORT_REQUIRED": "An import review report is required before commit.",
    "ACTIVE_TRACK_REQUIRED": "Choose an active guitar track before commit.",
    "REQUEST_TOO_LARGE": "The request is larger than the allowed limit.",
    "METHOD_NOT_ALLOWED": "Method not allowed.",
    "INVALID_HOST": "Requests must target the local loopback host.",
    "INVALID_ORIGIN": "Requests must come from the same local origin.",
    "AUTH_REQUIRED": "An API token is required.",
    "INVALID_API_TOKEN": "The API token is invalid.",
    "API_ROUTE_NOT_FOUND": "API route not found.",
    "ASSET_NOT_FOUND": "The requested built asset was not found.",
    "FRONTEND_NOT_BUILT": "The built frontend bundle is not available.",
    "STORAGE_ERROR": "The project could not be written to local storage.",
    "ANALYSIS_FAILED": "Audio analysis failed.",
    "INTERNAL_ERROR": "An unexpected server error occurred.",
}


class ApiError(Exception):
    """Domain/API error serialized through the canonical error envelope."""

    def __init__(
        self,
        code: str,
        message: str | None = None,
        *,
        status_code: int | None = None,
        details: list[str] | None = None,
    ) -> None:
        self.code = code
        self.message = ERROR_MESSAGES[code] if message is None else message
        self.status_code = ERROR_STATUS_CODES[code] if status_code is None else status_code
        self.details = details
        super().__init__(self.message)


def error_payload(
    code: str,
    message: str | None = None,
    details: list[str] | None = None,
) -> dict[str, Any]:
    error: dict[str, Any] = {
        "code": code,
        "message": ERROR_MESSAGES[code] if message is None else message,
    }
    if details:
        error["details"] = details
    return {"error": error}


def error_response(
    status_code: int,
    code: str,
    message: str | None = None,
    details: list[str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content=error_payload(code, message, details),
    )


def validation_details(errors: list[dict[str, Any]], *, prefix: str = "") -> list[str]:
    details: list[str] = []
    for error in errors:
        location = ".".join(
            str(part) for part in error.get("loc", ()) if part not in ("body", "query", "path")
        )
        field = f"{prefix}.{location}" if prefix and location else location or prefix
        message = str(error.get("msg", "Invalid value."))
        details.append(f"{field}: {message}" if field else message)
    return details


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status_code, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def handle_request_validation(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = validation_details(list(exc.errors()))
        return error_response(
            422,
            "VALIDATION_ERROR",
            details=details or ["The request is invalid."],
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "PROJECT_NOT_FOUND" if exc.status_code == 404 else "INTERNAL_ERROR"
        if exc.status_code == 405:
            code = "METHOD_NOT_ALLOWED"
        if exc.status_code == 422:
            code = "VALIDATION_ERROR"
        message = None if exc.detail is None else str(exc.detail)
        return error_response(exc.status_code, code, message)

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, _exc: Exception) -> JSONResponse:
        return error_response(500, "INTERNAL_ERROR")
