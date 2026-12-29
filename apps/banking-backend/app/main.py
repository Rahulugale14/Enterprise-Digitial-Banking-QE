import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core import clock
from app.core.config import settings
from app.core.db import get_db, init_db
from app.core.errors import ApiError, api_error_handler, validation_handler
from app.core.middleware import CorrelationAndSecurityMiddleware
from app.routers import accounts, admin, auth, beneficiaries, cards, customers, deposits, loans, testsupport, transactions, transfers
from app.seed import seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await seed()
    yield


app = FastAPI(title="Enterprise Digital Bank API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CorrelationAndSecurityMiddleware)
app.add_exception_handler(ApiError, api_error_handler)
app.add_exception_handler(RequestValidationError, validation_handler)

for r in (auth, customers, accounts, beneficiaries, transfers, transactions, deposits, loans, cards, admin):
    app.include_router(r.router)
if settings.enable_test_support:
    app.include_router(testsupport.router)


@app.get("/api/v1/health")
async def health():
    await get_db().command("ping") if not settings.mongo_url.startswith("mock://") else None
    return {"status": "UP", "clock_offset_seconds": clock.offset_seconds(), "test_support": settings.enable_test_support}


if settings.serve_frontend_dir and os.path.isdir(settings.serve_frontend_dir):
    app.mount("/assets", StaticFiles(directory=os.path.join(settings.serve_frontend_dir, "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        if full_path.startswith("api/"):
            from app.core.errors import err
            raise err(404, "NOT_FOUND", "Route not found")
        candidate = os.path.realpath(os.path.join(settings.serve_frontend_dir, full_path))
        root = os.path.realpath(settings.serve_frontend_dir)
        if full_path and candidate.startswith(root + os.sep) and os.path.isfile(candidate):  # static files, traversal-safe
            return FileResponse(candidate)
        return FileResponse(os.path.join(settings.serve_frontend_dir, "index.html"))
