import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from datetime import timedelta

from app.core import clock
from app.core.audit import audit
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user, require_roles
from app.core.util import clean, new_id

router = APIRouter(prefix="/api/v1/beneficiaries", tags=["beneficiaries"])


class BeneficiaryIn(BaseModel):
    name: str = Field(pattern=r"^[A-Za-z][A-Za-z .'-]{1,59}$")
    account_number: str = Field(pattern=r"^[A-Z0-9]{8,20}$")
    ifsc: str = Field(pattern=r"^[A-Z]{4}0[A-Z0-9]{6}$")
    bank_name: str | None = Field(default=None, max_length=60, pattern=r"^[^<>]*$")
    nickname: str | None = Field(default=None, max_length=30, pattern=r"^[^<>]*$")


async def refresh_status(b: dict) -> dict:
    """Lazy state transition: VERIFIED -> ACTIVE once the cooling period has elapsed."""
    if b["status"] == "VERIFIED" and b.get("cooling_until") and b["cooling_until"] <= clock.now():
        await get_db().beneficiaries.update_one({"_id": b["_id"]}, {"$set": {"status": "ACTIVE"}})
        b["status"] = "ACTIVE"
    return b


async def owned_beneficiary(user: dict, bid: str) -> dict:
    b = await get_db().beneficiaries.find_one({"_id": bid})
    if not b or (b["customer_id"] != user.get("customer_id") and not set(user["roles"]) & set(STAFF)):
        raise err(404, "BENEFICIARY_NOT_FOUND", "Beneficiary not found")
    return await refresh_status(b)


@router.post("", status_code=201)
async def add(body: BeneficiaryIn, user: dict = Depends(current_user)):
    db = get_db()
    cid = user.get("customer_id")
    if not cid:
        raise err(403, "FORBIDDEN", "Customer profile required")
    own = await db.accounts.find_one({"account_number": body.account_number, "customer_id": cid})
    if own:
        raise err(422, "SELF_BENEFICIARY", "You cannot add your own account as a beneficiary")
    doc = {"_id": new_id(), "customer_id": cid, **body.model_dump(), "status": "ADDED", "verified_at": None,
           "cooling_until": None, "approved_by": None, "created_at": clock.now()}
    try:
        await db.beneficiaries.insert_one(doc)
    except DuplicateKeyError:
        raise err(409, "DUPLICATE_BENEFICIARY", "Beneficiary already exists")
    await audit("BENEFICIARY_ADDED", actor_id=user["_id"], entity_type="beneficiary", entity_id=doc["_id"])
    return clean(doc)


@router.get("")
async def list_(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required")
    items = await get_db().beneficiaries.find({"customer_id": user["customer_id"]}).sort("created_at", 1).to_list(200)
    return {"items": [clean(await refresh_status(b)) for b in items]}


@router.get("/{bid}")
async def get(bid: str, user: dict = Depends(current_user)):
    return clean(await owned_beneficiary(user, bid))


@router.post("/{bid}/verify")
async def verify(bid: str, user: dict = Depends(current_user)):
    """Simulated penny-drop: internal accounts must exist; external accounts always verify."""
    db = get_db()
    b = await owned_beneficiary(user, bid)
    if b["status"] != "ADDED":
        raise err(409, "INVALID_STATE", f"Beneficiary is {b['status']}")
    if b["ifsc"].startswith("EDBL"):
        if not await db.accounts.find_one({"account_number": b["account_number"], "is_system": False}):
            await audit("BENEFICIARY_VERIFICATION_FAILED", actor_id=user["_id"], entity_type="beneficiary", entity_id=bid, outcome="FAILURE")
            raise err(422, "BENEFICIARY_ACCOUNT_NOT_FOUND", "Beneficiary account could not be verified")
    now = clock.now()
    await db.beneficiaries.update_one({"_id": bid}, {"$set": {
        "status": "VERIFIED", "verified_at": now, "cooling_until": now + timedelta(seconds=settings.beneficiary_cooling_seconds)}})
    await audit("BENEFICIARY_VERIFIED", actor_id=user["_id"], entity_type="beneficiary", entity_id=bid)
    return clean(await refresh_status(await db.beneficiaries.find_one({"_id": bid})))


@router.post("/{bid}/approve")
async def approve(bid: str, user: dict = Depends(require_roles(*STAFF))):
    """Maker-checker override: staff approval skips the cooling period."""
    db = get_db()
    b = await owned_beneficiary(user, bid)
    if b["status"] not in ("VERIFIED",):
        raise err(409, "INVALID_STATE", f"Beneficiary must be VERIFIED, is {b['status']}")
    await db.beneficiaries.update_one({"_id": bid}, {"$set": {"status": "ACTIVE", "approved_by": user["_id"]}})
    await audit("BENEFICIARY_APPROVED", actor_id=user["_id"], entity_type="beneficiary", entity_id=bid)
    return clean(await db.beneficiaries.find_one({"_id": bid}))


@router.delete("/{bid}", status_code=204)
async def delete(bid: str, user: dict = Depends(current_user)):
    b = await owned_beneficiary(user, bid)
    if b["customer_id"] != user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Only the owner can delete a beneficiary")
    await get_db().beneficiaries.delete_one({"_id": bid})
    await audit("BENEFICIARY_DELETED", actor_id=user["_id"], entity_type="beneficiary", entity_id=bid)
