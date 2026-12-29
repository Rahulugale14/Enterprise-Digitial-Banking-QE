import random
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core import clock
from app.core.audit import audit
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import err
from app.core.middleware import login_limiter
from app.core.security import (current_user, decode_token, hash_password, make_token, new_opaque_token, sha256,
                               validate_password_policy, verify_password)
from app.core.util import new_id, clean

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class MfaIn(BaseModel):
    mfa_token: str
    otp: str = Field(pattern=r"^\d{6}$")


class MfaResendIn(BaseModel):
    mfa_token: str


class RefreshIn(BaseModel):
    refresh_token: str


class ResetRequestIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ResetConfirmIn(BaseModel):
    token: str
    new_password: str


async def _issue_otp(user: dict) -> None:
    db = get_db()
    code = settings.otp_fixed_code or f"{random.SystemRandom().randint(0, 999999):06d}"
    await db.otps.update_many({"user_id": user["_id"], "consumed": False}, {"$set": {"consumed": True}})
    doc = {"_id": new_id(), "user_id": user["_id"], "otp_hash": sha256(code), "attempts": 0, "consumed": False,
           "expires_at": clock.now() + timedelta(seconds=settings.mfa_ttl_seconds), "created_at": clock.now()}
    if settings.enable_test_support:
        doc["otp_plain"] = code  # simulation only: lets automation read the "SMS"
    await db.otps.insert_one(doc)


async def _issue_session(user: dict) -> dict:
    db = get_db()
    sid = new_id()
    await db.sessions.insert_one({"_id": sid, "user_id": user["_id"], "revoked": False, "created_at": clock.now()})
    return await _issue_pair(user, sid)


async def _issue_pair(user: dict, sid: str) -> dict:
    db = get_db()
    refresh = new_opaque_token()
    await db.refresh_tokens.insert_one({
        "_id": new_id(), "token_hash": sha256(refresh), "user_id": user["_id"], "sid": sid, "used": False,
        "expires_at": clock.now() + timedelta(seconds=settings.refresh_ttl_seconds), "created_at": clock.now()})
    return {"access_token": make_token("access", user, settings.access_ttl_seconds, sid), "refresh_token": refresh,
            "token_type": "Bearer", "expires_in": settings.access_ttl_seconds,
            "user": {"id": user["_id"], "username": user["username"], "roles": user["roles"],
                     "customer_id": user.get("customer_id")}}


@router.post("/login")
async def login(body: LoginIn, request: Request):
    db = get_db()
    ip = request.client.host if request.client else "unknown"
    wait = login_limiter.check(f"{ip}:{body.username.lower()}", settings.login_rate_limit_per_min)
    if wait:
        raise err(429, "RATE_LIMITED", "Too many login attempts", headers={"Retry-After": str(wait)})
    user = await db.users.find_one({"username": body.username.lower()})
    if not user:
        await audit("LOGIN_FAILED", actor_id=None, outcome="FAILURE", details={"username": body.username, "reason": "unknown_user"})
        raise err(401, "INVALID_CREDENTIALS", "Invalid username or password")
    if user["status"] == "LOCKED" and user.get("locked_until") and user["locked_until"] <= clock.now():
        await db.users.update_one({"_id": user["_id"]}, {"$set": {"status": "ACTIVE", "failed_attempts": 0, "locked_until": None}})
        user.update(status="ACTIVE", failed_attempts=0)
        await audit("ACCOUNT_AUTO_UNLOCKED", actor_id=user["_id"], entity_type="user", entity_id=user["_id"])
    if user["status"] == "LOCKED":
        await audit("LOGIN_BLOCKED_LOCKED", actor_id=user["_id"], outcome="FAILURE", actor_username=user["username"])
        raise err(423, "ACCOUNT_LOCKED", "Account is locked. Contact support or try later.")
    if user["status"] != "ACTIVE":
        raise err(403, "USER_DISABLED", "User is disabled")
    if not verify_password(user["password_hash"], body.password):
        attempts = user.get("failed_attempts", 0) + 1
        upd = {"failed_attempts": attempts}
        locked = attempts >= settings.lockout_threshold
        if locked:
            upd.update(status="LOCKED", locked_until=clock.now() + timedelta(minutes=settings.lockout_minutes))
        await db.users.update_one({"_id": user["_id"]}, {"$set": upd})
        await audit("LOGIN_FAILED", actor_id=user["_id"], actor_username=user["username"], outcome="FAILURE",
                    entity_type="user", entity_id=user["_id"], details={"attempts": attempts})
        if locked:
            await audit("ACCOUNT_LOCKED", actor_id=user["_id"], actor_username=user["username"], entity_type="user",
                        entity_id=user["_id"], outcome="SUCCESS", details={"threshold": settings.lockout_threshold})
            raise err(423, "ACCOUNT_LOCKED", "Account is locked after repeated failed attempts")
        raise err(401, "INVALID_CREDENTIALS", "Invalid username or password")
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"failed_attempts": 0}})
    await _issue_otp(user)
    await audit("LOGIN_PASSWORD_OK", actor_id=user["_id"], actor_username=user["username"])
    return {"mfa_required": True, "mfa_token": make_token("mfa", user, settings.mfa_ttl_seconds),
            "otp_expires_in": settings.mfa_ttl_seconds, "delivery": "SIMULATED_SMS"}


@router.post("/mfa/verify")
async def mfa_verify(body: MfaIn):
    db = get_db()
    payload = decode_token(body.mfa_token, "mfa")
    user = await db.users.find_one({"_id": payload["sub"]})
    if not user or user["status"] != "ACTIVE":
        raise err(401, "USER_INACTIVE", "User is not active")
    otp = await db.otps.find_one({"user_id": user["_id"], "consumed": False}, sort=[("created_at", -1)])
    if not otp:
        raise err(401, "OTP_NOT_FOUND", "No active OTP. Request a new one.")
    if otp["expires_at"] <= clock.now():
        raise err(401, "OTP_EXPIRED", "OTP has expired")
    if sha256(body.otp) != otp["otp_hash"]:
        attempts = otp["attempts"] + 1
        await db.otps.update_one({"_id": otp["_id"]}, {"$set": {"attempts": attempts, "consumed": attempts >= settings.otp_max_attempts}})
        await audit("MFA_FAILED", actor_id=user["_id"], actor_username=user["username"], outcome="FAILURE", details={"attempts": attempts})
        if attempts >= settings.otp_max_attempts:
            raise err(401, "OTP_ATTEMPTS_EXCEEDED", "Too many invalid OTP attempts. Log in again.")
        raise err(401, "INVALID_OTP", "Invalid OTP")
    await db.otps.update_one({"_id": otp["_id"]}, {"$set": {"consumed": True}})
    await audit("LOGIN_SUCCESS", actor_id=user["_id"], actor_username=user["username"])
    return await _issue_session(user)


@router.post("/mfa/resend")
async def mfa_resend(body: MfaResendIn):
    payload = decode_token(body.mfa_token, "mfa")
    user = await get_db().users.find_one({"_id": payload["sub"]})
    if not user:
        raise err(401, "INVALID_TOKEN", "Token is invalid")
    await _issue_otp(user)
    return {"message": "OTP re-sent", "otp_expires_in": settings.mfa_ttl_seconds}


@router.post("/refresh")
async def refresh(body: RefreshIn):
    db = get_db()
    rec = await db.refresh_tokens.find_one({"token_hash": sha256(body.refresh_token)})
    if not rec:
        raise err(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid")
    if rec["used"]:  # reuse of a rotated token => assume theft, kill the whole session
        await db.sessions.update_one({"_id": rec["sid"]}, {"$set": {"revoked": True}})
        await audit("REFRESH_TOKEN_REUSE", actor_id=rec["user_id"], outcome="FAILURE", entity_type="session", entity_id=rec["sid"])
        raise err(401, "REFRESH_TOKEN_REUSED", "Refresh token reuse detected; session revoked")
    if rec["expires_at"] <= clock.now():
        raise err(401, "REFRESH_TOKEN_EXPIRED", "Refresh token has expired")
    session = await db.sessions.find_one({"_id": rec["sid"]})
    if not session or session["revoked"]:
        raise err(401, "SESSION_REVOKED", "Session is no longer valid")
    user = await db.users.find_one({"_id": rec["user_id"]})
    if not user or user["status"] != "ACTIVE":
        raise err(401, "USER_INACTIVE", "User is not active")
    await db.refresh_tokens.update_one({"_id": rec["_id"]}, {"$set": {"used": True}})
    return await _issue_pair(user, rec["sid"])


@router.post("/logout", status_code=204)
async def logout(user: dict = Depends(current_user)):
    await get_db().sessions.update_one({"_id": user["sid"]}, {"$set": {"revoked": True}})
    await audit("LOGOUT", actor_id=user["_id"], actor_username=user["username"])


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    return clean(user, drop=("sid", "failed_attempts", "locked_until"))


@router.post("/password-reset/request", status_code=202)
async def reset_request(body: ResetRequestIn):
    db = get_db()
    user = await db.users.find_one({"username": body.email.lower()})
    if user:
        token = new_opaque_token()
        doc = {"_id": new_id(), "user_id": user["_id"], "token_hash": sha256(token), "used": False,
               "expires_at": clock.now() + timedelta(minutes=15), "created_at": clock.now()}
        if settings.enable_test_support:
            doc["token_plain"] = token
        await db.password_resets.insert_one(doc)
        await audit("PASSWORD_RESET_REQUESTED", actor_id=user["_id"], actor_username=user["username"])
    return {"message": "If the account exists, reset instructions were sent"}  # identical response: no enumeration


@router.post("/password-reset/confirm")
async def reset_confirm(body: ResetConfirmIn):
    db = get_db()
    validate_password_policy(body.new_password)
    rec = await db.password_resets.find_one({"token_hash": sha256(body.token), "used": False})
    if not rec or rec["expires_at"] <= clock.now():
        raise err(400, "INVALID_RESET_TOKEN", "Reset token is invalid or expired")
    await db.password_resets.update_one({"_id": rec["_id"]}, {"$set": {"used": True}})
    await db.users.update_one({"_id": rec["user_id"]}, {"$set": {"password_hash": hash_password(body.new_password)}})
    await db.sessions.update_many({"user_id": rec["user_id"]}, {"$set": {"revoked": True}})
    await audit("PASSWORD_RESET_COMPLETED", actor_id=rec["user_id"])
    return {"message": "Password updated"}
