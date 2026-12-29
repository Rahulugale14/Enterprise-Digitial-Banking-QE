import hashlib
import re
import secrets
import uuid
from datetime import timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import Depends, Header

from app.core import clock
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import err

_ph = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1)  # light params: test speed, not production
PASSWORD_RE = re.compile(r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{10,128}$")

ROLES = {"CUSTOMER", "ADMIN", "AUDITOR", "RELATIONSHIP_MANAGER"}


def hash_password(p: str) -> str:
    return _ph.hash(p)


def verify_password(hashed: str, p: str) -> bool:
    try:
        return _ph.verify(hashed, p)
    except (VerifyMismatchError, InvalidHashError):
        return False


def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def validate_password_policy(p: str):
    if not PASSWORD_RE.match(p):
        raise err(422, "WEAK_PASSWORD", "Password must be 10+ chars with upper, lower, digit and special character")


def _epoch(dt) -> int:
    return int(dt.timestamp()) if dt.tzinfo else int(dt.replace(tzinfo=__import__("datetime").timezone.utc).timestamp())


def make_token(kind: str, user: dict, ttl: int, sid: str | None = None) -> str:
    now = clock.now()
    payload = {"sub": user["_id"], "typ": kind, "roles": user["roles"], "sid": sid,
               "iat": _epoch(now), "exp": _epoch(now + timedelta(seconds=ttl)), "jti": str(uuid.uuid4())}
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str, expected: str) -> dict:
    try:
        # exp is verified manually against the controllable test clock
        payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"], options={"verify_exp": False, "verify_iat": False})
    except jwt.PyJWTError:
        raise err(401, "INVALID_TOKEN", "Token is invalid")
    if payload.get("typ") != expected:
        raise err(401, "INVALID_TOKEN", "Wrong token type")
    if payload["exp"] < _epoch(clock.now()):
        raise err(401, "TOKEN_EXPIRED", "Token has expired")
    return payload


def new_opaque_token() -> str:
    return secrets.token_urlsafe(32)


async def current_user(authorization: str | None = Header(default=None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise err(401, "UNAUTHENTICATED", "Authentication required", headers={"WWW-Authenticate": "Bearer"})
    payload = decode_token(authorization.split(" ", 1)[1].strip(), "access")
    db = get_db()
    session = await db.sessions.find_one({"_id": payload["sid"]})
    if not session or session.get("revoked"):
        raise err(401, "SESSION_REVOKED", "Session is no longer valid")
    user = await db.users.find_one({"_id": payload["sub"]})
    if not user or user.get("status") != "ACTIVE":
        raise err(401, "USER_INACTIVE", "User is not active")
    user["sid"] = payload["sid"]
    return user


def require_roles(*roles: str):
    async def dep(user: dict = Depends(current_user)) -> dict:
        if not set(user["roles"]) & set(roles):
            raise err(403, "FORBIDDEN", "You do not have permission to perform this action")
        return user
    return dep


STAFF = ("ADMIN", "RELATIONSHIP_MANAGER")
