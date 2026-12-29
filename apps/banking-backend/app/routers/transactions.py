from typing import Literal

from fastapi import APIRouter, Depends, Query

from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user
from app.core.util import clean
from app.routers.accounts import _parse_day

router = APIRouter(prefix="/api/v1/transactions", tags=["transactions"])


async def search(base: dict, *, q, status, tx_type, min_amount, max_amount, date_from, date_to, page, page_size):
    query = dict(base)
    if q:
        query["reference"] = q
    if status:
        query["status"] = status
    if tx_type:
        query["type"] = tx_type
    if min_amount is not None or max_amount is not None:
        query["amount"] = {**({"$gte": min_amount} if min_amount is not None else {}),
                           **({"$lte": max_amount} if max_amount is not None else {})}
    if date_from or date_to:
        rng = {}
        if date_from:
            rng["$gte"] = _parse_day(date_from)
        if date_to:
            rng["$lte"] = _parse_day(date_to).replace(hour=23, minute=59, second=59)
        query["created_at"] = rng
    coll = get_db().transactions
    total = await coll.count_documents(query)
    items = await coll.find(query).sort([("created_at", -1), ("_id", 1)]).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return total, items


@router.get("")
async def list_transactions(account_id: str | None = None, q: str | None = None,
                            status: Literal["INITIATED", "PENDING", "SUCCESS", "FAILED", "REVERSED"] | None = None,
                            type: str | None = None, min_amount: int | None = Query(default=None, ge=0),
                            max_amount: int | None = Query(default=None, ge=0), date_from: str | None = None,
                            date_to: str | None = None, page: int = Query(default=1, ge=1),
                            page_size: int = Query(default=10, ge=1, le=100), user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required; staff use /admin/transactions")
    accs = await get_db().accounts.find({"customer_id": user["customer_id"]}).to_list(100)
    ids = [a["_id"] for a in accs]
    if account_id:
        if account_id not in ids:
            raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")
        ids = [account_id]
    base = {"$or": [{"source_account_id": {"$in": ids}}, {"destination_account_id": {"$in": ids}}]}
    total, items = await search(base, q=q, status=status, tx_type=type, min_amount=min_amount, max_amount=max_amount,
                                date_from=date_from, date_to=date_to, page=page, page_size=page_size)
    out = []
    for t in items:
        v = clean(t, drop=("customer_id",))
        v["direction"] = "DEBIT" if t["source_account_id"] in ids else "CREDIT"
        out.append(v)
    return {"items": out, "total": total, "page": page, "page_size": page_size,
            "total_pages": max(1, -(-total // page_size))}


@router.get("/{tx_id}")
async def get_transaction(tx_id: str, user: dict = Depends(current_user)):
    db = get_db()
    tx = await db.transactions.find_one({"$or": [{"_id": tx_id}, {"reference": tx_id}]})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    mine = {a["_id"] for a in await db.accounts.find({"customer_id": user.get("customer_id")}).to_list(100)}
    if not ({tx["source_account_id"], tx["destination_account_id"]} & mine) and not set(user["roles"]) & (set(STAFF) | {"AUDITOR"}):
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    return clean(tx, drop=("customer_id",))
