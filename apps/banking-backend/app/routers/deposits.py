from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, StrictInt

from app.core import clock, money
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user, require_roles
from app.core.util import clean
from app.routers.accounts import owned_account
from app.services import ledger
from app.services.ledger import SYS

router = APIRouter(prefix="/api/v1/fixed-deposits", tags=["fixed-deposits"])
MIN_PRINCIPAL = 1_000_000  # 10,000.00
MIN_TENURE, MAX_TENURE = 3, 120
PREMATURE_PENALTY_BPS = 100


class FdIn(BaseModel):
    account_id: str
    principal: StrictInt = Field(gt=0, le=10**12)
    tenure_months: StrictInt = Field(ge=1, le=600)


def _validate(principal: int, tenure: int):
    if principal < MIN_PRINCIPAL:
        raise err(422, "PRINCIPAL_BELOW_MINIMUM", f"Minimum principal is {MIN_PRINCIPAL} minor units", {"min": MIN_PRINCIPAL})
    if not MIN_TENURE <= tenure <= MAX_TENURE:
        raise err(422, "INVALID_TENURE", f"Tenure must be {MIN_TENURE}-{MAX_TENURE} months")


@router.get("/calculator")
async def calculator(principal: int = Query(gt=0), tenure_months: int = Query(gt=0), user: dict = Depends(current_user)):
    _validate(principal, tenure_months)
    bps = money.fd_rate_bps(tenure_months)
    mat = money.fd_maturity(principal, bps, tenure_months)
    return {"principal": principal, "tenure_months": tenure_months, "interest_rate_bps": bps,
            "maturity_amount": mat, "interest_earned": mat - principal}


@router.post("", status_code=201)
async def create(body: FdIn, user: dict = Depends(current_user)):
    db = get_db()
    _validate(body.principal, body.tenure_months)
    acc = await owned_account(user, body.account_id, staff_ok=False)
    bps = money.fd_rate_bps(body.tenure_months)
    mat = money.fd_maturity(body.principal, bps, body.tenure_months)
    tx = await ledger.create_tx(type_="FD_CREATE", amount=body.principal, source=acc["_id"], dest=SYS["FD"],
                                customer_id=acc["customer_id"], remarks="Fixed deposit booking")
    try:
        await ledger.move(tx, acc["_id"], SYS["FD"], body.principal)
    except Exception:
        await ledger.set_status(tx, "FAILED", "DEBIT_FAILED")
        raise
    await ledger.set_status(tx, "SUCCESS")
    now = clock.now()
    fd = {"_id": ledger.new_id(), "customer_id": acc["customer_id"], "account_id": acc["_id"],
          "principal": body.principal, "tenure_months": body.tenure_months, "interest_rate_bps": bps,
          "maturity_amount": mat, "status": "ACTIVE", "start_date": now,
          "maturity_date": now + timedelta(days=round(body.tenure_months * 30.4375)),
          "booking_reference": tx["reference"], "payout_amount": None, "closed_at": None}
    await db.fixed_deposits.insert_one(fd)
    await audit("FD_CREATED", actor_id=user["_id"], entity_type="fixed_deposit", entity_id=fd["_id"], details={"principal": body.principal})
    return clean(fd)


@router.get("")
async def list_(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required")
    items = await get_db().fixed_deposits.find({"customer_id": user["customer_id"]}).sort("start_date", -1).to_list(100)
    return {"items": [clean(i) for i in items]}


async def _owned_fd(user: dict, fd_id: str, staff_ok: bool = False) -> dict:
    fd = await get_db().fixed_deposits.find_one({"_id": fd_id})
    if not fd or (fd["customer_id"] != user.get("customer_id") and not (staff_ok and set(user["roles"]) & set(STAFF))):
        raise err(404, "FD_NOT_FOUND", "Fixed deposit not found")
    return fd


@router.get("/{fd_id}")
async def get(fd_id: str, user: dict = Depends(current_user)):
    return clean(await _owned_fd(user, fd_id, staff_ok=True))


async def _payout(fd: dict, amount: int, status: str, tx_type: str, actor: dict):
    tx = await ledger.create_tx(type_=tx_type, amount=amount, source=SYS["FD"], dest=fd["account_id"],
                                customer_id=fd["customer_id"], remarks=f"FD {fd['_id'][:8]} payout")
    await ledger.move(tx, SYS["FD"], fd["account_id"], amount)
    await ledger.set_status(tx, "SUCCESS")
    await get_db().fixed_deposits.update_one({"_id": fd["_id"]}, {"$set": {
        "status": status, "payout_amount": amount, "closed_at": clock.now(), "payout_reference": tx["reference"]}})
    await audit(f"FD_{status}", actor_id=actor["_id"], entity_type="fixed_deposit", entity_id=fd["_id"], details={"payout": amount})
    return clean(await get_db().fixed_deposits.find_one({"_id": fd["_id"]}))


@router.post("/{fd_id}/withdraw")
async def premature_withdraw(fd_id: str, user: dict = Depends(current_user)):
    fd = await _owned_fd(user, fd_id)
    if fd["status"] != "ACTIVE":
        raise err(409, "FD_NOT_ACTIVE", f"Fixed deposit is {fd['status']}")
    if clock.now() >= fd["maturity_date"]:
        raise err(409, "FD_MATURED", "Deposit has matured; use maturity processing")
    elapsed_months = max(1, int((clock.now() - fd["start_date"]).days / 30.4375))
    bps = max(0, fd["interest_rate_bps"] - PREMATURE_PENALTY_BPS)
    payout = money.fd_maturity(fd["principal"], bps, elapsed_months)
    return await _payout(fd, payout, "WITHDRAWN_EARLY", "FD_WITHDRAWAL", user)


@router.post("/{fd_id}/mature")
async def mature(fd_id: str, user: dict = Depends(require_roles(*STAFF))):
    fd = await _owned_fd(user, fd_id, staff_ok=True)
    if fd["status"] != "ACTIVE":
        raise err(409, "FD_NOT_ACTIVE", f"Fixed deposit is {fd['status']}")
    if clock.now() < fd["maturity_date"]:
        raise err(409, "FD_NOT_MATURED", "Maturity date has not been reached")
    return await _payout(fd, fd["maturity_amount"], "MATURED", "FD_MATURITY", user)
