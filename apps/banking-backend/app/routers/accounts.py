import csv
import io
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel

from app.core import clock
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user, require_roles
from app.core.util import clean
from app.routers.customers import _create_account

router = APIRouter(prefix="/api/v1/accounts", tags=["accounts"])


class AccountCreateIn(BaseModel):
    account_type: Literal["SAVINGS", "CURRENT"]
    customer_id: str | None = None


class StatusIn(BaseModel):
    status: Literal["ACTIVE", "FROZEN", "CLOSED"]


def view(acc: dict) -> dict:
    out = clean(acc)
    out["available_balance"] = acc["balance"] - acc.get("hold_amount", 0)
    return out


async def owned_account(user: dict, account_id: str, staff_ok: bool = True) -> dict:
    acc = await get_db().accounts.find_one({"_id": account_id})
    if not acc or acc.get("is_system"):
        raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")
    if acc["customer_id"] == user.get("customer_id"):
        return acc
    if staff_ok and set(user["roles"]) & (set(STAFF) | {"AUDITOR"}):
        return acc
    raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")  # 404 not 403: do not reveal existence (BOLA/IDOR)


@router.get("")
async def list_accounts(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required; staff use /admin/accounts")
    accs = await get_db().accounts.find({"customer_id": user["customer_id"]}).sort("created_at", 1).to_list(50)
    return {"items": [view(a) for a in accs]}


@router.post("", status_code=201)
async def create_account(body: AccountCreateIn, user: dict = Depends(current_user)):
    db = get_db()
    cid = user.get("customer_id")
    if body.customer_id and body.customer_id != cid:
        if not set(user["roles"]) & set(STAFF):
            raise err(403, "FORBIDDEN", "You cannot open accounts for other customers")
        cid = body.customer_id
    if not cid:
        raise err(403, "FORBIDDEN", "Customer profile required")
    cust = await db.customers.find_one({"_id": cid})
    if not cust:
        raise err(404, "CUSTOMER_NOT_FOUND", "Customer not found")
    if cust["status"] != "ACTIVE":
        raise err(409, "CUSTOMER_NOT_APPROVED", "Customer KYC must be approved before opening accounts")
    acc = await _create_account(cid, body.account_type)
    await audit("ACCOUNT_OPENED", actor_id=user["_id"], entity_type="account", entity_id=acc["_id"], details={"type": body.account_type})
    return view(acc)


@router.get("/{account_id}")
async def get_account(account_id: str, user: dict = Depends(current_user)):
    return view(await owned_account(user, account_id))


@router.patch("/{account_id}/status")
async def set_status(account_id: str, body: StatusIn, user: dict = Depends(require_roles(*STAFF))):
    acc = await owned_account(user, account_id)
    if body.status == "CLOSED" and acc["balance"] != 0:
        raise err(409, "BALANCE_NOT_ZERO", "Account balance must be zero to close")
    await get_db().accounts.update_one({"_id": account_id}, {"$set": {"status": body.status}})
    await audit("ACCOUNT_STATUS_CHANGED", actor_id=user["_id"], entity_type="account", entity_id=account_id,
                details={"from": acc["status"], "to": body.status})
    return view(await get_db().accounts.find_one({"_id": account_id}))


@router.get("/{account_id}/statement")
async def statement(account_id: str, format: Literal["json", "csv"] = "json", user: dict = Depends(current_user),
                    date_from: str | None = Query(default=None), date_to: str | None = Query(default=None)):
    acc = await owned_account(user, account_id)
    q: dict = {"account_id": account_id}
    rng = {}
    if date_from:
        rng["$gte"] = _parse_day(date_from)
    if date_to:
        rng["$lt"] = _parse_day(date_to).replace(hour=23, minute=59, second=59)
    if rng:
        q["created_at"] = rng
    rows = await get_db().ledger.find(q).sort("created_at", 1).to_list(5000)
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["date", "reference", "direction", "amount_minor", "balance_after_minor"])
        for r in rows:
            w.writerow([clock.iso(r["created_at"]), r["reference"], r["direction"], r["amount"], r["balance_after"]])
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="statement-{acc["account_number"]}.csv"'})
    return {"account_number": acc["account_number"], "closing_balance": acc["balance"],
            "entries": [clean(r) for r in rows]}


def _parse_day(s: str):
    from datetime import datetime
    try:
        return datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        raise err(422, "INVALID_DATE", "Dates must be YYYY-MM-DD")
