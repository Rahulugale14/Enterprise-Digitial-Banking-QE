from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, StrictInt

from app.core import clock, money
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user, require_roles
from app.core.util import clean, new_id
from app.routers.accounts import owned_account
from app.routers.customers import age_on
from app.services import ledger
from app.services.ledger import SYS

router = APIRouter(prefix="/api/v1/loans", tags=["loans"])
RATES_BPS = {"PERSONAL": 1200, "AUTO": 950, "HOME": 850}
MIN_AMOUNT, MAX_AMOUNT = 5_000_000, 500_000_000  # 50,000 .. 50,00,000


class LoanIn(BaseModel):
    account_id: str
    loan_type: Literal["PERSONAL", "AUTO", "HOME"]
    amount: StrictInt = Field(gt=0, le=10**12)
    tenure_months: StrictInt = Field(ge=6, le=360)
    monthly_income: StrictInt = Field(ge=0, le=10**12)


class DecisionIn(BaseModel):
    decision: Literal["APPROVE", "REJECT"]
    reason: str | None = Field(default=None, max_length=200)


class RepayIn(BaseModel):
    amount: StrictInt | None = Field(default=None, gt=0, le=10**12)


def eligibility(amount: int, tenure: int, income: int, age: int, rate: int) -> list[str]:
    reasons = []
    if not MIN_AMOUNT <= amount <= MAX_AMOUNT:
        reasons.append("AMOUNT_OUT_OF_RANGE")
    if not 21 <= age <= 65:
        reasons.append("AGE_OUT_OF_RANGE")
    if income <= 0 or money.emi(amount, rate, tenure) > income // 2:
        reasons.append("EMI_EXCEEDS_50_PERCENT_OF_INCOME")
    return reasons


@router.post("", status_code=201)
async def apply(body: LoanIn, user: dict = Depends(current_user)):
    db = get_db()
    acc = await owned_account(user, body.account_id, staff_ok=False)
    cust = await db.customers.find_one({"_id": acc["customer_id"]})
    if cust["status"] != "ACTIVE":
        raise err(409, "CUSTOMER_NOT_APPROVED", "Customer must be KYC-approved")
    rate = RATES_BPS[body.loan_type]
    age = age_on(__import__("datetime").date.fromisoformat(cust["date_of_birth"]), clock.now().date())
    reasons = eligibility(body.amount, body.tenure_months, body.monthly_income, age, rate)
    loan = {"_id": new_id(), "customer_id": acc["customer_id"], "account_id": acc["_id"], "loan_type": body.loan_type,
            "principal": body.amount, "tenure_months": body.tenure_months, "interest_rate_bps": rate,
            "emi": money.emi(body.amount, rate, body.tenure_months), "monthly_income": body.monthly_income,
            "status": "REJECTED" if reasons else "PENDING_APPROVAL", "rejection_reasons": reasons,
            "outstanding_principal": 0, "created_at": clock.now(), "decided_by": None}
    await db.loans.insert_one(loan)
    await audit("LOAN_APPLIED" if not reasons else "LOAN_AUTO_REJECTED", actor_id=user["_id"], entity_type="loan",
                entity_id=loan["_id"], details={"reasons": reasons, "amount": body.amount})
    return clean(loan)


async def _owned_loan(user: dict, loan_id: str, staff_ok=True) -> dict:
    loan = await get_db().loans.find_one({"_id": loan_id})
    if not loan or (loan["customer_id"] != user.get("customer_id") and not (staff_ok and set(user["roles"]) & set(STAFF))):
        raise err(404, "LOAN_NOT_FOUND", "Loan not found")
    return loan


@router.get("")
async def list_(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(403, "FORBIDDEN", "Customer profile required")
    items = await get_db().loans.find({"customer_id": user["customer_id"]}).sort("created_at", -1).to_list(100)
    return {"items": [clean(i) for i in items]}


@router.get("/{loan_id}")
async def get(loan_id: str, user: dict = Depends(current_user)):
    return clean(await _owned_loan(user, loan_id))


@router.post("/{loan_id}/decision")
async def decide(loan_id: str, body: DecisionIn, user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    loan = await _owned_loan(user, loan_id)
    if loan["status"] != "PENDING_APPROVAL":
        raise err(409, "INVALID_STATE", f"Loan is {loan['status']}")
    if body.decision == "REJECT":
        await db.loans.update_one({"_id": loan_id}, {"$set": {"status": "REJECTED", "decided_by": user["_id"], "rejection_reasons": [body.reason or "MANUAL_REJECTION"]}})
        await audit("LOAN_REJECTED", actor_id=user["_id"], entity_type="loan", entity_id=loan_id)
        return clean(await db.loans.find_one({"_id": loan_id}))
    tx = await ledger.create_tx(type_="LOAN_DISBURSEMENT", amount=loan["principal"], source=SYS["LOAN"], dest=loan["account_id"],
                                customer_id=loan["customer_id"], remarks=f"Loan {loan_id[:8]} disbursement")
    await ledger.move(tx, SYS["LOAN"], loan["account_id"], loan["principal"])
    await ledger.set_status(tx, "SUCCESS")
    await db.loans.update_one({"_id": loan_id}, {"$set": {"status": "ACTIVE", "decided_by": user["_id"], "outstanding_principal": loan["principal"], "disbursement_reference": tx["reference"]}})
    await audit("LOAN_APPROVED", actor_id=user["_id"], entity_type="loan", entity_id=loan_id)
    return clean(await db.loans.find_one({"_id": loan_id}))


@router.post("/{loan_id}/repayments", status_code=201)
async def repay(loan_id: str, body: RepayIn, user: dict = Depends(current_user)):
    db = get_db()
    loan = await _owned_loan(user, loan_id, staff_ok=False)
    if loan["status"] != "ACTIVE":
        raise err(409, "LOAN_NOT_ACTIVE", f"Loan is {loan['status']}")
    interest = money.monthly_interest(loan["outstanding_principal"], loan["interest_rate_bps"])
    payoff = loan["outstanding_principal"] + interest
    amount = body.amount if body.amount is not None else min(loan["emi"], payoff)
    if amount > payoff:
        raise err(422, "OVERPAYMENT", "Payment exceeds amount due", {"max_payable": payoff})
    if amount <= interest:
        raise err(422, "PAYMENT_BELOW_INTEREST", "Payment must exceed the interest due", {"interest_due": interest})
    principal_part = amount - interest
    tx = await ledger.create_tx(type_="LOAN_REPAYMENT", amount=amount, source=loan["account_id"], dest=SYS["LOAN"],
                                customer_id=loan["customer_id"], remarks=f"Loan {loan_id[:8]} repayment")
    try:
        await ledger.move(tx, loan["account_id"], SYS["LOAN"], amount)
    except Exception as e:
        await ledger.set_status(tx, "FAILED", getattr(e, "code", "ERROR"))
        raise
    await ledger.set_status(tx, "SUCCESS")
    outstanding = loan["outstanding_principal"] - principal_part
    await db.loans.update_one({"_id": loan_id}, {"$set": {"outstanding_principal": outstanding, "status": "CLOSED" if outstanding == 0 else "ACTIVE"}})
    rep = {"_id": new_id(), "loan_id": loan_id, "customer_id": loan["customer_id"], "amount": amount,
           "interest_component": interest, "principal_component": principal_part, "outstanding_after": outstanding,
           "transaction_reference": tx["reference"], "paid_at": clock.now()}
    await db.loan_repayments.insert_one(rep)
    await audit("LOAN_REPAYMENT", actor_id=user["_id"], entity_type="loan", entity_id=loan_id, details={"amount": amount})
    return clean(rep)


@router.get("/{loan_id}/repayments")
async def repayments(loan_id: str, user: dict = Depends(current_user)):
    await _owned_loan(user, loan_id)
    items = await get_db().loan_repayments.find({"loan_id": loan_id}).sort("paid_at", 1).to_list(1000)
    return {"items": [clean(i) for i in items]}
