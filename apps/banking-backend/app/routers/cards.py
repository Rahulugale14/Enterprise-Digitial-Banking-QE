import random
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, StrictInt

from app.core import clock
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import ApiError, err
from app.core.security import current_user
from app.core.util import clean, luhn_complete, new_id
from app.routers.accounts import owned_account
from app.services import ledger
from app.services.ledger import SYS

router = APIRouter(prefix="/api/v1/cards", tags=["cards"])
MAX_DAILY_LIMIT = 50_000_000  # 5,00,000.00


class CardIn(BaseModel):
    account_id: str
    card_type: Literal["DEBIT", "CREDIT"]
    daily_limit: StrictInt = Field(default=10_000_000, gt=0)
    credit_limit: StrictInt = Field(default=0, ge=0, le=500_000_000)


class LimitIn(BaseModel):
    daily_limit: StrictInt = Field(gt=0)


class PurchaseIn(BaseModel):
    amount: StrictInt = Field(gt=0, le=10**10)
    merchant: str = Field(min_length=2, max_length=60, pattern=r"^[^<>]*$")


async def _owned_card(user: dict, card_id: str) -> dict:
    card = await get_db().cards.find_one({"_id": card_id})
    if not card or card["customer_id"] != user.get("customer_id"):
        raise err(404, "CARD_NOT_FOUND", "Card not found")
    return card


def view(card: dict) -> dict:
    out = clean(card)
    out["masked_number"] = f"**** **** **** {card['last4']}"
    return out


@router.post("", status_code=201)
async def issue(body: CardIn, user: dict = Depends(current_user)):
    acc = await owned_account(user, body.account_id, staff_ok=False)
    if body.daily_limit > MAX_DAILY_LIMIT:
        raise err(422, "LIMIT_TOO_HIGH", "Daily limit exceeds maximum", {"max": MAX_DAILY_LIMIT})
    if body.card_type == "CREDIT" and body.credit_limit <= 0:
        raise err(422, "CREDIT_LIMIT_REQUIRED", "Credit cards need a credit_limit")
    number = luhn_complete("4000" + "".join(random.choice("0123456789") for _ in range(11)))
    year = clock.now().year + 5
    card = {"_id": new_id(), "customer_id": acc["customer_id"], "account_id": acc["_id"], "card_type": body.card_type,
            "last4": number[-4:], "status": "ACTIVE", "daily_limit": body.daily_limit,
            "credit_limit": body.credit_limit, "credit_used": 0, "expiry_month": clock.now().month,
            "expiry_year": year, "created_at": clock.now()}  # full PAN is never stored
    await get_db().cards.insert_one(card)
    await audit("CARD_ISSUED", actor_id=user["_id"], entity_type="card", entity_id=card["_id"], details={"type": body.card_type})
    return view(card)


@router.get("")
async def list_(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required")
    items = await get_db().cards.find({"customer_id": user["customer_id"]}).to_list(50)
    return {"items": [view(c) for c in items]}


@router.get("/{card_id}")
async def get(card_id: str, user: dict = Depends(current_user)):
    return view(await _owned_card(user, card_id))


@router.post("/{card_id}/block")
async def block(card_id: str, user: dict = Depends(current_user)):
    card = await _owned_card(user, card_id)
    if card["status"] == "BLOCKED":
        raise err(409, "ALREADY_BLOCKED", "Card is already blocked")
    await get_db().cards.update_one({"_id": card_id}, {"$set": {"status": "BLOCKED"}})
    await audit("CARD_BLOCKED", actor_id=user["_id"], entity_type="card", entity_id=card_id)
    return view(await get_db().cards.find_one({"_id": card_id}))


@router.post("/{card_id}/unblock")
async def unblock(card_id: str, user: dict = Depends(current_user)):
    card = await _owned_card(user, card_id)
    if card["status"] != "BLOCKED":
        raise err(409, "NOT_BLOCKED", "Card is not blocked")
    await get_db().cards.update_one({"_id": card_id}, {"$set": {"status": "ACTIVE"}})
    await audit("CARD_UNBLOCKED", actor_id=user["_id"], entity_type="card", entity_id=card_id)
    return view(await get_db().cards.find_one({"_id": card_id}))


@router.patch("/{card_id}/limits")
async def limits(card_id: str, body: LimitIn, user: dict = Depends(current_user)):
    await _owned_card(user, card_id)
    if body.daily_limit > MAX_DAILY_LIMIT:
        raise err(422, "LIMIT_TOO_HIGH", "Daily limit exceeds maximum", {"max": MAX_DAILY_LIMIT})
    await get_db().cards.update_one({"_id": card_id}, {"$set": {"daily_limit": body.daily_limit}})
    await audit("CARD_LIMIT_CHANGED", actor_id=user["_id"], entity_type="card", entity_id=card_id, details={"daily_limit": body.daily_limit})
    return view(await get_db().cards.find_one({"_id": card_id}))


@router.post("/{card_id}/transactions", status_code=201)
async def purchase(card_id: str, body: PurchaseIn, user: dict = Depends(current_user)):
    """Simulates a merchant authorisation. Declines are recorded too (needed for card history tests)."""
    db = get_db()
    card = await _owned_card(user, card_id)
    reason = None
    today = clock.now().replace(hour=0, minute=0, second=0, microsecond=0)
    spent = sum(t["amount"] for t in await db.card_transactions.find({"card_id": card_id, "status": "APPROVED", "created_at": {"$gte": today}}).to_list(5000))
    if card["status"] != "ACTIVE":
        reason = "CARD_BLOCKED"
    elif (card["expiry_year"], card["expiry_month"]) < (clock.now().year, clock.now().month):
        reason = "CARD_EXPIRED"
    elif spent + body.amount > card["daily_limit"]:
        reason = "DAILY_LIMIT_EXCEEDED"
    elif card["card_type"] == "CREDIT" and card["credit_used"] + body.amount > card["credit_limit"]:
        reason = "CREDIT_LIMIT_EXCEEDED"
    ctx = {"_id": new_id(), "card_id": card_id, "customer_id": card["customer_id"], "merchant": body.merchant,
           "amount": body.amount, "status": "DECLINED", "decline_reason": reason, "transaction_reference": None, "created_at": clock.now()}
    if reason is None:
        if card["card_type"] == "DEBIT":
            tx = await ledger.create_tx(type_="CARD_PURCHASE", amount=body.amount, source=card["account_id"], dest=SYS["CARD"],
                                        customer_id=card["customer_id"], remarks=body.merchant)
            try:
                await ledger.move(tx, card["account_id"], SYS["CARD"], body.amount)
            except ApiError as e:
                await ledger.set_status(tx, "FAILED", e.code)
                ctx["decline_reason"] = e.code
            else:
                await ledger.set_status(tx, "SUCCESS")
                ctx.update(status="APPROVED", decline_reason=None, transaction_reference=tx["reference"])
        else:
            await db.cards.update_one({"_id": card_id}, {"$inc": {"credit_used": body.amount}})
            ctx.update(status="APPROVED", decline_reason=None)
    await db.card_transactions.insert_one(ctx)
    await audit("CARD_TXN_" + ctx["status"], actor_id=user["_id"], entity_type="card", entity_id=card_id,
                outcome="SUCCESS" if ctx["status"] == "APPROVED" else "FAILURE", details={"amount": body.amount, "reason": ctx["decline_reason"]})
    return clean(ctx)


@router.get("/{card_id}/transactions")
async def history(card_id: str, user: dict = Depends(current_user)):
    await _owned_card(user, card_id)
    items = await get_db().card_transactions.find({"card_id": card_id}).sort("created_at", -1).to_list(500)
    return {"items": [clean(i) for i in items]}
