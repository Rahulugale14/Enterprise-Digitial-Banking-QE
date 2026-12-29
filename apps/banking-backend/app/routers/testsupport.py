"""Test-support surface. Mounted only when ENABLE_TEST_SUPPORT=true. Never enable in a real environment."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core import clock
from app.core.db import get_db
from app.core.errors import err
from app.core.middleware import login_limiter

router = APIRouter(prefix="/api/v1/_test", tags=["test-support"])


class AdvanceIn(BaseModel):
    seconds: int = Field(gt=0, le=10 * 365 * 86400)


class CleanupIn(BaseModel):
    email_prefix: str = Field(min_length=4, max_length=60)


@router.get("/otp")
async def peek_otp(username: str):
    db = get_db()
    user = await db.users.find_one({"username": username.lower()})
    if not user:
        raise err(404, "USER_NOT_FOUND", "User not found")
    otp = await db.otps.find_one({"user_id": user["_id"], "consumed": False}, sort=[("created_at", -1)])
    if not otp:
        raise err(404, "OTP_NOT_FOUND", "No active OTP")
    return {"otp": otp["otp_plain"]}


@router.get("/password-reset-token")
async def peek_reset(email: str):
    db = get_db()
    user = await db.users.find_one({"username": email.lower()})
    rec = user and await db.password_resets.find_one({"user_id": user["_id"], "used": False}, sort=[("created_at", -1)])
    if not rec:
        raise err(404, "RESET_NOT_FOUND", "No active reset token")
    return {"token": rec["token_plain"]}


@router.post("/clock/advance")
async def advance(body: AdvanceIn):
    clock.advance(body.seconds)
    return {"offset_seconds": clock.offset_seconds(), "now": clock.iso(clock.now())}


@router.post("/clock/reset")
async def reset_clock():
    clock.reset()
    return {"offset_seconds": 0, "now": clock.iso(clock.now())}


@router.post("/rate-limit/reset")
async def reset_limits():
    login_limiter.reset()
    return {"ok": True}


@router.get("/ledger/{reference}")
async def ledger_view(reference: str):
    """Ledger proof for a transaction: entries, balanced flag and per-account cache-vs-ledger consistency."""
    db = get_db()
    tx = await db.transactions.find_one({"reference": reference})
    if not tx:
        raise err(404, "TRANSACTION_NOT_FOUND", "Transaction not found")
    entries = await db.ledger.find({"transaction_id": tx["_id"]}).sort("created_at", 1).to_list(100)
    debits = sum(e["amount"] for e in entries if e["direction"] == "DEBIT")
    credits = sum(e["amount"] for e in entries if e["direction"] == "CREDIT")
    return {"reference": reference, "status": tx["status"], "entry_count": len(entries), "total_debits": debits,
            "total_credits": credits, "balanced": debits == credits,
            "entries": [{"account_id": e["account_id"], "direction": e["direction"], "amount": e["amount"], "balance_after": e["balance_after"]} for e in entries]}


@router.get("/accounts/{account_id}/consistency")
async def consistency(account_id: str):
    db = get_db()
    acc = await db.accounts.find_one({"_id": account_id})
    if not acc:
        raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")
    entries = await db.ledger.find({"account_id": account_id}).to_list(100000)
    derived = sum(e["amount"] if e["direction"] == "CREDIT" else -e["amount"] for e in entries)
    return {"account_id": account_id, "stored_balance": acc["balance"], "ledger_balance": derived,
            "consistent": acc["balance"] == derived, "entry_count": len(entries)}


@router.post("/cleanup")
async def cleanup(body: CleanupIn):
    """Cascade-delete data created by test runs, selected by the customer email prefix (run-scoped)."""
    db = get_db()
    custs = await db.customers.find({"email": {"$regex": "^" + __import__("re").escape(body.email_prefix.lower())}}).to_list(10000)
    cids = [c["_id"] for c in custs]
    if not cids:
        return {"deleted_customers": 0}
    uids = [c["user_id"] for c in custs]
    accs = [a["_id"] for a in await db.accounts.find({"customer_id": {"$in": cids}}).to_list(10000)]
    txs = [t["_id"] for t in await db.transactions.find({"$or": [{"customer_id": {"$in": cids}}, {"source_account_id": {"$in": accs}}]}).to_list(100000)]
    cards = [c["_id"] for c in await db.cards.find({"customer_id": {"$in": cids}}).to_list(1000)]
    doomed = await db.ledger.find({"$or": [{"transaction_id": {"$in": txs}}, {"account_id": {"$in": accs}}]}).to_list(1000000)
    for e in doomed:  # keep shared system accounts consistent with the ledger once the rows are gone
        if e["account_id"].startswith("SYS-"):
            await db.accounts.update_one({"_id": e["account_id"]}, {"$inc": {"balance": -(e["amount"] if e["direction"] == "CREDIT" else -e["amount"])}})
    await db.ledger.delete_many({"_id": {"$in": [e["_id"] for e in doomed]}})
    await db.transactions.delete_many({"_id": {"$in": txs}})
    await db.card_transactions.delete_many({"card_id": {"$in": cards}})
    for coll in ("beneficiaries", "fixed_deposits", "loans", "loan_repayments", "cards", "kyc_documents", "idempotency"):
        await db[coll].delete_many({"customer_id": {"$in": cids}})
    await db.accounts.delete_many({"customer_id": {"$in": cids}})
    for coll in ("otps", "sessions", "refresh_tokens", "password_resets"):
        await db[coll].delete_many({"user_id": {"$in": uids}})
    await db.audit_logs.delete_many({"$or": [{"actor_id": {"$in": uids}}, {"actor_username": {"$regex": "^" + __import__("re").escape(body.email_prefix.lower())}}]})
    await db.users.delete_many({"_id": {"$in": uids}})
    await db.customers.delete_many({"_id": {"$in": cids}})
    return {"deleted_customers": len(cids), "deleted_accounts": len(accs), "deleted_transactions": len(txs)}


ALLOWED_COLLECTIONS = {"users", "customers", "accounts", "transactions", "ledger", "beneficiaries", "fixed_deposits", "loans",
                       "loan_repayments", "cards", "card_transactions", "audit_logs", "idempotency", "sessions", "kyc_documents"}
_HIDDEN = {"password_hash", "otp_hash", "otp_plain", "token_hash", "national_id"}


class QueryIn(BaseModel):
    collection: str
    filter: dict = Field(default_factory=dict)
    limit: int = Field(default=100, ge=1, le=1000)


def _plain_filter(f: dict) -> dict:
    """Only equality and $in on plain keys: this is a read-only inspection tool, not a general query surface."""
    out = {}
    for k, v in f.items():
        if k.startswith("$"):
            raise err(422, "FILTER_NOT_ALLOWED", "Operators are not allowed at top level")
        if isinstance(v, dict):
            if set(v) != {"$in"} or not isinstance(v["$in"], list):
                raise err(422, "FILTER_NOT_ALLOWED", "Only $in is supported")
        out["_id" if k == "id" else k] = v
    return out


@router.post("/db/query")
async def db_query(body: QueryIn):
    if body.collection not in ALLOWED_COLLECTIONS:
        raise err(422, "COLLECTION_NOT_ALLOWED", "Collection not allowed")
    from app.core.util import clean
    rows = await get_db()[body.collection].find(_plain_filter(body.filter)).sort("_id", 1).limit(body.limit).to_list(body.limit)
    items = []
    for r in rows:
        view = {k: v for k, v in clean(r).items() if k not in _HIDDEN}
        # derived, non-secret facts so tests can assert "stored hashed / never plaintext" without seeing the secret
        if body.collection == "users":
            view["password_hash_scheme"] = r["password_hash"].split("$")[1] if r["password_hash"].startswith("$") else "PLAINTEXT"
        if body.collection == "customers":
            view["national_id_stored"] = bool(r.get("national_id"))
        items.append(view)
    return {"items": items}
