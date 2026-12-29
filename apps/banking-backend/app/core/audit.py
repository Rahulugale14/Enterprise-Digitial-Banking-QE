import uuid
from contextvars import ContextVar

from app.core import clock
from app.core.db import get_db

correlation_id_var: ContextVar[str | None] = ContextVar("correlation_id", default=None)
_SENSITIVE = {"password", "otp", "token", "refresh_token", "access_token", "mfa_token", "new_password", "pan", "national_id"}


def scrub(details):
    if isinstance(details, dict):
        return {k: ("***" if k.lower() in _SENSITIVE else scrub(v)) for k, v in details.items()}
    if isinstance(details, list):
        return [scrub(v) for v in details]
    return details


async def audit(action: str, *, actor_id: str | None, entity_type: str | None = None, entity_id: str | None = None,
                outcome: str = "SUCCESS", details: dict | None = None, actor_username: str | None = None):
    """Append-only audit record. Sensitive keys are masked before persistence."""
    await get_db().audit_logs.insert_one({
        "_id": str(uuid.uuid4()), "action": action, "actor_id": actor_id, "actor_username": actor_username,
        "entity_type": entity_type, "entity_id": entity_id, "outcome": outcome,
        "details": scrub(details or {}), "correlation_id": correlation_id_var.get(), "created_at": clock.now(),
    })
