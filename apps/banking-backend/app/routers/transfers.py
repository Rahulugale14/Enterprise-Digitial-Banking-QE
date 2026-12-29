import hashlib
import json
from typing import Literal

from fastapi import APIRouter, Depends, Header
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StrictInt
from pymongo.errors import DuplicateKeyError

from app.core import clock
from app.core.audit import audit, correlation_id_var
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import ApiError, err
from app.core.security import STAFF, current_user, require_roles
from app.core.util import clean, new_id
from app.routers.accounts import owned_account
from app.routers.beneficiaries import owned_beneficiary
from app.services import ledger
from app.services.ledger import SYS

router = APIRouter(prefix="/api/v1/transfers", tags=["transfers"])

# (min, max) per mode in minor units
MODE_LIMITS = {"INTERNAL": (100, 100_000_000), "IMPS": (100, 50_000_000),
               "NEFT": (100, 250_000_000), "RTGS": (20_000_000, 1_000_000_000)}
INSTANT = {"INTERNAL", "IMPS"}


class TransferIn(BaseModel):
    source_account_id: str
    beneficiary_id: str
    amount: StrictInt = Field(gt=0, le=10**12, description="minor units (paise)")
    mode: Literal["INTERNAL", "NEFT", "RTGS", "IMPS"]
    remarks: str | None = Field(default=None, max_length=140, pattern=r"^[^<>]*$")


def tx_view(tx: dict) -> dict:
    return clean(tx, drop=("customer_id",))


async def _daily_total(customer_id: str) -> int:
    start = clock.now().replace(hour=0, minute=0, second=0, microsecond=0)
    rows = await get_db().transactions.find({
        "customer_id": customer_id, "type": "TRANSFER", "status": {"$in": ["SUCCESS", "PENDING"]},
        "created_at": {"$gte": start}}).to_list(10000)
    return sum(r["amount"] for r in rows)


async def _process(body: TransferIn, user: dict, key: str) -> tuple[int, dict]:
    db = get_db()
    cid = user.get("customer_id")
    if not cid:
        raise err(403, "FORBIDDEN", "Customer profile required")
    src = await owned_account(user, body.source_account_id, staff_ok=False)
    ben = await owned_beneficiary(user, body.beneficiary_id)
    if src["status"] != "ACTIVE":
        raise err(409, "ACCOUNT_NOT_ACTIVE", f"Source account is {src['status']}")
    if ben["status"] != "ACTIVE":
        raise err(409, "BENEFICIARY_NOT_ACTIVE", f"Beneficiary is {ben['status']}")
    lo, hi = MODE_LIMITS[body.mode]
    if body.amount < lo:
        raise err(422, "AMOUNT_BELOW_MINIMUM", f"{body.mode} minimum is {lo} minor units", {"min": lo})
    if body.amount > hi:
        raise err(422, "AMOUNT_ABOVE_MAXIMUM", f"{body.mode} maximum is {hi} minor units", {"max": hi})
    dest = await db.accounts.find_one({"account_number": ben["account_number"], "is_system": False}) \
        if ben["ifsc"].startswith("EDBL") else None
    if body.mode == "INTERNAL" and not dest:
        raise err(422, "INTERNAL_REQUIRES_BANK_ACCOUNT", "INTERNAL transfers need an Enterprise Digital Bank beneficiary")
    if dest and dest["_id"] == src["_id"]:
        raise err(422, "SAME_ACCOUNT", "Source and destination are the same")
    if await _daily_total(cid) + body.amount > settings.daily_transfer_limit:
        raise err(422, "DAILY_LIMIT_EXCEEDED", "Daily transfer limit exceeded", {"limit": settings.daily_transfer_limit})

    final_dest = dest["_id"] if dest else SYS["EXTERNAL"]
    tx = await ledger.create_tx(type_="TRANSFER", amount=body.amount, source=src["_id"], dest=dest["_id"] if dest else None,
                                customer_id=cid, mode=body.mode, remarks=body.remarks, beneficiary_id=ben["_id"],
                                idempotency_key=key, extra={"beneficiary_account_number": ben["account_number"]})
    try:
        if body.mode in INSTANT:
            await ledger.move(tx, src["_id"], final_dest, body.amount)
            await ledger.set_status(tx, "SUCCESS")
        else:  # NEFT / RTGS: funds leave the customer now, settle via clearing later
            await ledger.move(tx, src["_id"], SYS["CLEARING"], body.amount)
            await ledger.set_status(tx, "PENDING")
    except ApiError as e:
        if e.code in ("INSUFFICIENT_FUNDS", "ACCOUNT_NOT_ACTIVE"):
            await ledger.set_status(tx, "FAILED", e.code)
            await audit("TRANSFER_FAILED", actor_id=user["_id"], actor_username=user["username"], entity_type="transaction",
                        entity_id=tx["_id"], outcome="FAILURE", details={"reference": tx["reference"], "reason": e.code, "amount": body.amount})
            return e.status, {"error": {"code": e.code, "message": e.message, "details": {"reference": tx["reference"], "status": "FAILED"}},
                              "correlation_id": correlation_id_var.get()}
        await db.transactions.delete_one({"_id": tx["_id"]})
        raise
    await audit("TRANSFER_INITIATED" if tx["status"] == "PENDING" else "TRANSFER_COMPLETED", actor_id=user["_id"],
                actor_username=user["username"], entity_type="transaction", entity_id=tx["_id"],
                details={"reference": tx["reference"], "amount": body.amount, "mode": body.mode})
    return 201, tx_view(tx)


@router.post("", status_code=201)
async def create_transfer(body: TransferIn, user: dict = Depends(current_user),
                          idempotency_key: str | None = Header(default=None, alias="Idempotency-Key")):
    if not idempotency_key or not (8 <= len(idempotency_key) <= 64):
        raise err(400, "MISSING_IDEMPOTENCY_KEY", "Idempotency-Key header (8-64 chars) is required")
    db = get_db()
    fingerprint = hashlib.sha256(json.dumps(body.model_dump(), sort_keys=True).encode()).hexdigest()
    claim = {"_id": new_id(), "customer_id": user.get("customer_id") or user["_id"], "key": idempotency_key,
             "fingerprint": fingerprint, "state": "IN_PROGRESS", "response": None, "created_at": clock.now()}
    try:
        await db.idempotency.insert_one(claim)
    except DuplicateKeyError:
        existing = await db.idempotency.find_one({"customer_id": claim["customer_id"], "key": idempotency_key})
        if existing["fingerprint"] != fingerprint:
            raise err(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different request")
        if existing["state"] == "IN_PROGRESS":
            raise err(409, "REQUEST_IN_PROGRESS", "A request with this Idempotency-Key is still processing")
        return JSONResponse(existing["response"]["body"], status_code=existing["response"]["status"],
                            headers={"Idempotent-Replay": "true"})
    try:
        status, payload = await _process(body, user, idempotency_key)
    except Exception:
        await db.idempotency.delete_one({"_id": claim["_id"]})  # nothing was committed: let the client retry
        raise
    await db.idempotency.update_one({"_id": claim["_id"]}, {"$set": {"state": "DONE", "response": {"status": status, "body": payload}}})
    return JSONResponse(payload, status_code=status)


@router.get("/{reference}")
async def get_transfer(reference: str, user: dict = Depends(current_user)):
    tx = await get_db().transactions.find_one({"reference": reference})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    if tx.get("customer_id") != user.get("customer_id") and not set(user["roles"]) & (set(STAFF) | {"AUDITOR"}):
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    return tx_view(tx)


@router.post("/{reference}/reverse")
async def reverse(reference: str, user: dict = Depends(require_roles("ADMIN"))):
    db = get_db()
    tx = await db.transactions.find_one({"reference": reference, "type": "TRANSFER"})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    if tx["status"] != "SUCCESS":
        raise err(409, "NOT_REVERSIBLE", f"Only SUCCESS transfers can be reversed (status {tx['status']})")
    rev = await ledger.create_tx(type_="REVERSAL", amount=tx["amount"], source=tx["destination_account_id"],
                                 dest=tx["source_account_id"], customer_id=tx["customer_id"], mode=tx["mode"],
                                 remarks=f"Reversal of {reference}", related_reference=reference)
    try:
        await ledger.move(rev, tx["destination_account_id"] or SYS["EXTERNAL"], tx["source_account_id"], tx["amount"])
    except ApiError as e:
        await ledger.set_status(rev, "FAILED", e.code)
        raise err(409, "REVERSAL_NOT_POSSIBLE", f"Reversal failed: {e.code}", {"reversal_reference": rev["reference"]})
    await ledger.set_status(rev, "SUCCESS")
    await ledger.set_status(tx, "REVERSED")
    await audit("TRANSFER_REVERSED", actor_id=user["_id"], actor_username=user["username"], entity_type="transaction",
                entity_id=tx["_id"], details={"reference": reference, "reversal": rev["reference"]})
    return {"original": tx_view(tx), "reversal": tx_view(rev)}
