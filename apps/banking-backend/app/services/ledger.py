"""Double-entry ledger primitives. Balance on an account document is a cache of the ledger; tests assert they agree."""
from app.core import clock
from app.core.db import get_db
from app.core.errors import err
from app.core.util import new_id, gen_reference

SYS = {"CASH": "SYS-CASH", "FD": "SYS-FD", "LOAN": "SYS-LOAN", "CLEARING": "SYS-CLEARING",
       "EXTERNAL": "SYS-EXTERNAL", "CARD": "SYS-CARD"}


async def _debit(account_id: str, amount: int) -> int:
    db = get_db()
    acc = await db.accounts.find_one({"_id": account_id})
    if not acc:
        raise err(404, "ACCOUNT_NOT_FOUND", "Account not found")
    if acc.get("is_system"):
        res = await db.accounts.find_one_and_update({"_id": account_id}, {"$inc": {"balance": -amount}},
                                                    return_document=True)
        return res["balance"]
    # conditional update = atomic check-and-debit (no overdraw even under concurrency)
    res = await db.accounts.find_one_and_update(
        {"_id": account_id, "status": "ACTIVE", "balance": {"$gte": amount}},
        {"$inc": {"balance": -amount}}, return_document=True)
    if res is None:
        if acc["status"] != "ACTIVE":
            raise err(409, "ACCOUNT_NOT_ACTIVE", f"Account is {acc['status']}")
        raise err(422, "INSUFFICIENT_FUNDS", "Insufficient balance")
    return res["balance"]


async def _credit(account_id: str, amount: int) -> int:
    db = get_db()
    acc = await db.accounts.find_one({"_id": account_id})
    if not acc:
        raise err(404, "ACCOUNT_NOT_FOUND", "Destination account not found")
    if not acc.get("is_system") and acc["status"] != "ACTIVE":
        raise err(409, "ACCOUNT_NOT_ACTIVE", f"Destination account is {acc['status']}")
    res = await db.accounts.find_one_and_update({"_id": account_id}, {"$inc": {"balance": amount}},
                                                return_document=True)
    return res["balance"]


async def move(tx: dict, from_acc: str, to_acc: str, amount: int):
    """Debit one account and credit another, writing a balanced ledger pair. Compensates on partial failure."""
    if amount <= 0:
        raise err(422, "INVALID_AMOUNT", "Amount must be positive")
    db = get_db()
    debit_balance = await _debit(from_acc, amount)
    try:
        credit_balance = await _credit(to_acc, amount)
    except Exception:
        await db.accounts.update_one({"_id": from_acc}, {"$inc": {"balance": amount}})
        raise
    now = clock.now()
    base = {"transaction_id": tx["_id"], "reference": tx["reference"], "created_at": now}
    await db.ledger.insert_many([
        {"_id": new_id(), **base, "account_id": from_acc, "direction": "DEBIT", "amount": amount,
         "balance_after": debit_balance},
        {"_id": new_id(), **base, "account_id": to_acc, "direction": "CREDIT", "amount": amount,
         "balance_after": credit_balance},
    ])


async def create_tx(*, type_: str, amount: int, source: str | None, dest: str | None, customer_id: str | None,
                    status: str = "INITIATED", mode: str | None = None, remarks: str | None = None,
                    beneficiary_id: str | None = None, idempotency_key: str | None = None,
                    related_reference: str | None = None, extra: dict | None = None) -> dict:
    now = clock.now()
    tx = {"_id": new_id(), "reference": gen_reference({"TRANSFER": "TXN", "REVERSAL": "REV"}.get(type_, "TXN")),
          "type": type_, "mode": mode, "status": status, "source_account_id": source,
          "destination_account_id": dest, "beneficiary_id": beneficiary_id, "customer_id": customer_id,
          "amount": amount, "currency": "INR", "remarks": remarks, "idempotency_key": idempotency_key,
          "failure_reason": None, "related_reference": related_reference, "created_at": now, "updated_at": now,
          "completed_at": None, **(extra or {})}
    await get_db().transactions.insert_one(tx)
    return tx


async def set_status(tx: dict, status: str, failure_reason: str | None = None):
    now = clock.now()
    upd = {"status": status, "updated_at": now, "failure_reason": failure_reason}
    if status in ("SUCCESS", "FAILED", "REVERSED"):
        upd["completed_at"] = now
    await get_db().transactions.update_one({"_id": tx["_id"]}, {"$set": upd})
    tx.update(upd)
