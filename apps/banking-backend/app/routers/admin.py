import re
from typing import Literal

from fastapi import APIRouter, Depends, Query
from typing import Annotated
from pydantic import BaseModel, Field, StrictInt

from app.core import clock
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import ApiError, err
from app.core.security import ROLES, STAFF, hash_password, require_roles, validate_password_policy
from app.core.util import clean, new_id
from app.routers.accounts import view as account_view
from app.routers.transactions import search as search_transactions
from app.services import ledger
from app.services.ledger import SYS

Email = Annotated[str, Field(pattern=r"^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$", max_length=254)]
router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
VIEWERS = (*STAFF, "AUDITOR")


class DepositIn(BaseModel):
    amount: StrictInt = Field(gt=0, le=10**12)
    narration: str = Field(default="Cash deposit", max_length=140, pattern=r"^[^<>]*$")


class FailIn(BaseModel):
    reason: str = Field(default="SETTLEMENT_REJECTED", max_length=100)


class RolesIn(BaseModel):
    roles: list[Literal["CUSTOMER", "ADMIN", "AUDITOR", "RELATIONSHIP_MANAGER"]] = Field(min_length=1)


class StaffIn(BaseModel):
    username: Email
    password: str
    roles: list[Literal["ADMIN", "AUDITOR", "RELATIONSHIP_MANAGER"]] = Field(min_length=1)


def _page(items: list, total: int, page: int, size: int) -> dict:
    return {"items": items, "total": total, "page": page, "page_size": size, "total_pages": max(1, -(-total // size))}


@router.get("/dashboard")
async def dashboard(user: dict = Depends(require_roles(*VIEWERS))):
    db = get_db()
    return {
        "customers_total": await db.customers.count_documents({}),
        "customers_pending_kyc": await db.customers.count_documents({"status": "PENDING_KYC"}),
        "accounts_total": await db.accounts.count_documents({"is_system": False}),
        "transactions_total": await db.transactions.count_documents({}),
        "transactions_pending": await db.transactions.count_documents({"status": "PENDING"}),
        "transactions_failed": await db.transactions.count_documents({"status": "FAILED"}),
        "loans_pending_approval": await db.loans.count_documents({"status": "PENDING_APPROVAL"}),
        "locked_users": await db.users.count_documents({"status": "LOCKED"}),
    }


@router.get("/customers")
async def customers(q: str | None = None, status: str | None = None, page: int = Query(1, ge=1),
                    page_size: int = Query(10, ge=1, le=100), user: dict = Depends(require_roles(*VIEWERS))):
    query: dict = {}
    if status:
        query["status"] = status
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}  # escaped: no regex injection
        query["$or"] = [{"email": rx}, {"first_name": rx}, {"last_name": rx}, {"_id": q}]
    db = get_db()
    total = await db.customers.count_documents(query)
    items = await db.customers.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return _page([clean(i, drop=("national_id",)) for i in items], total, page, page_size)


@router.get("/accounts")
async def accounts(q: str | None = None, customer_id: str | None = None, page: int = Query(1, ge=1),
                   page_size: int = Query(10, ge=1, le=100), user: dict = Depends(require_roles(*VIEWERS))):
    query: dict = {"is_system": False}
    if customer_id:
        query["customer_id"] = customer_id
    if q:
        query["account_number"] = {"$regex": re.escape(q), "$options": "i"}
    db = get_db()
    total = await db.accounts.count_documents(query)
    items = await db.accounts.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return _page([account_view(i) for i in items], total, page, page_size)


@router.get("/transactions")
async def transactions(q: str | None = None, status: str | None = None, type: str | None = None,
                       min_amount: int | None = None, max_amount: int | None = None, date_from: str | None = None,
                       date_to: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=100),
                       user: dict = Depends(require_roles(*VIEWERS))):
    total, items = await search_transactions({}, q=q, status=status, tx_type=type, min_amount=min_amount,
                                             max_amount=max_amount, date_from=date_from, date_to=date_to, page=page, page_size=page_size)
    return _page([clean(i) for i in items], total, page, page_size)


@router.get("/approvals")
async def approvals(user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    return {
        "customers": [clean(c, drop=("national_id",)) for c in await db.customers.find({"status": "PENDING_KYC", "kyc_status": "KYC_SUBMITTED"}).to_list(100)],
        "beneficiaries": [clean(b) for b in await db.beneficiaries.find({"status": "VERIFIED"}).to_list(100)],
        "loans": [clean(l) for l in await db.loans.find({"status": "PENDING_APPROVAL"}).to_list(100)],
        "transactions": [clean(t) for t in await db.transactions.find({"status": "PENDING"}).to_list(100)],
    }


@router.get("/audit-logs")
async def audit_logs(action: str | None = None, actor_username: str | None = None, entity_id: str | None = None,
                     outcome: Literal["SUCCESS", "FAILURE"] | None = None, page: int = Query(1, ge=1),
                     page_size: int = Query(20, ge=1, le=200), user: dict = Depends(require_roles("ADMIN", "AUDITOR"))):
    query = {k: v for k, v in {"action": action, "actor_username": actor_username, "entity_id": entity_id, "outcome": outcome}.items() if v}
    db = get_db()
    total = await db.audit_logs.count_documents(query)
    items = await db.audit_logs.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return _page([clean(i) for i in items], total, page, page_size)


@router.get("/users")
async def users(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), user: dict = Depends(require_roles("ADMIN"))):
    db = get_db()
    total = await db.users.count_documents({})
    items = await db.users.find({}).sort("created_at", 1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return _page([clean(i, drop=("failed_attempts",)) for i in items], total, page, page_size)


@router.post("/users", status_code=201)
async def create_staff(body: StaffIn, user: dict = Depends(require_roles("ADMIN"))):
    db = get_db()
    validate_password_policy(body.password)
    if await db.users.find_one({"username": body.username.lower()}):
        raise err(409, "USER_EXISTS", "User already exists")
    doc = {"_id": new_id(), "username": body.username.lower(), "password_hash": hash_password(body.password),
           "roles": body.roles, "customer_id": None, "status": "ACTIVE", "failed_attempts": 0, "locked_until": None, "created_at": clock.now()}
    await db.users.insert_one(doc)
    await audit("USER_CREATED", actor_id=user["_id"], actor_username=user["username"], entity_type="user", entity_id=doc["_id"], details={"roles": body.roles})
    return clean(doc)


@router.patch("/users/{user_id}/roles")
async def set_roles(user_id: str, body: RolesIn, user: dict = Depends(require_roles("ADMIN"))):
    db = get_db()
    target = await db.users.find_one({"_id": user_id})
    if not target:
        raise err(404, "USER_NOT_FOUND", "User not found")
    if target["_id"] == user["_id"]:
        raise err(409, "SELF_ROLE_CHANGE", "You cannot change your own roles")
    await db.users.update_one({"_id": user_id}, {"$set": {"roles": body.roles}})
    await db.sessions.update_many({"user_id": user_id}, {"$set": {"revoked": True}})  # force re-login with new roles
    await audit("USER_ROLES_CHANGED", actor_id=user["_id"], actor_username=user["username"], entity_type="user", entity_id=user_id, details={"from": target["roles"], "to": body.roles})
    return clean(await db.users.find_one({"_id": user_id}))


@router.post("/users/{user_id}/unlock")
async def unlock(user_id: str, user: dict = Depends(require_roles("ADMIN"))):
    db = get_db()
    target = await db.users.find_one({"_id": user_id})
    if not target:
        raise err(404, "USER_NOT_FOUND", "User not found")
    await db.users.update_one({"_id": user_id}, {"$set": {"status": "ACTIVE", "failed_attempts": 0, "locked_until": None}})
    await audit("ACCOUNT_UNLOCKED", actor_id=user["_id"], actor_username=user["username"], entity_type="user", entity_id=user_id)
    return clean(await db.users.find_one({"_id": user_id}))


@router.post("/accounts/{account_id}/deposit", status_code=201)
async def cash_deposit(account_id: str, body: DepositIn, user: dict = Depends(require_roles("ADMIN"))):
    acc = await get_db().accounts.find_one({"_id": account_id, "is_system": False})
    if not acc:
        raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")
    tx = await ledger.create_tx(type_="DEPOSIT", amount=body.amount, source=SYS["CASH"], dest=account_id,
                                customer_id=acc["customer_id"], remarks=body.narration)
    await ledger.move(tx, SYS["CASH"], account_id, body.amount)
    await ledger.set_status(tx, "SUCCESS")
    await audit("CASH_DEPOSIT", actor_id=user["_id"], actor_username=user["username"], entity_type="account", entity_id=account_id,
                details={"amount": body.amount, "reference": tx["reference"]})
    return clean(tx)


@router.post("/transactions/{reference}/settle")
async def settle(reference: str, user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    tx = await db.transactions.find_one({"reference": reference})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    if tx["status"] != "PENDING":
        raise err(409, "NOT_PENDING", f"Transaction is {tx['status']}")
    await ledger.move(tx, SYS["CLEARING"], tx["destination_account_id"] or SYS["EXTERNAL"], tx["amount"])
    await ledger.set_status(tx, "SUCCESS")
    await audit("TRANSFER_SETTLED", actor_id=user["_id"], actor_username=user["username"], entity_type="transaction", entity_id=tx["_id"], details={"reference": reference})
    return clean(tx)


@router.post("/transactions/{reference}/fail")
async def fail(reference: str, body: FailIn, user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    tx = await db.transactions.find_one({"reference": reference})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    if tx["status"] != "PENDING":
        raise err(409, "NOT_PENDING", f"Transaction is {tx['status']}")
    await ledger.move(tx, SYS["CLEARING"], tx["source_account_id"], tx["amount"])  # refund
    await ledger.set_status(tx, "FAILED", body.reason)
    await audit("TRANSFER_SETTLEMENT_FAILED_REFUNDED", actor_id=user["_id"], actor_username=user["username"], entity_type="transaction",
                entity_id=tx["_id"], outcome="FAILURE", details={"reference": reference, "reason": body.reason})
    return clean(tx)
