from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details=None, headers: dict | None = None):
        self.status, self.code, self.message, self.details, self.headers = status, code, message, details, headers or {}


def err(status: int, code: str, message: str, details=None, headers=None) -> ApiError:
    return ApiError(status, code, message, details, headers)


def _body(request: Request, code: str, message: str, details=None) -> dict:
    return {"error": {"code": code, "message": message, "details": details},
            "correlation_id": getattr(request.state, "correlation_id", None)}


async def api_error_handler(request: Request, exc: ApiError):
    return JSONResponse(_body(request, exc.code, exc.message, exc.details), status_code=exc.status, headers=exc.headers)


async def validation_handler(request: Request, exc: RequestValidationError):
    details = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"], "type": e["type"]}
               for e in exc.errors()]
    return JSONResponse(_body(request, "VALIDATION_ERROR", "Request validation failed", details), status_code=422)
