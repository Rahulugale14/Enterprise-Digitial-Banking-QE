import hashlib
import random
from datetime import date

from fastapi import APIRouter, Depends, File, Form, UploadFile
from typing import Annotated
from pydantic import BaseModel, Field, field_validator, StrictInt
from pymongo.errors import DuplicateKeyError

from app.core import clock
from app.core.audit import audit
from app.core.db import get_db
from app.core.errors import err
from app.core.security import STAFF, current_user, hash_password, require_roles, validate_password_policy
from app.core.util import clean, new_id

Email = Annotated[str, Field(pattern=r"^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$", max_length=254)]
router = APIRouter(prefix="/api/v1/customers", tags=["customers"])

NAME_RE = r"^[A-Za-z][A-Za-z .'-]{0,59}$"
DOC_TYPES = {"PASSPORT", "AADHAAR", "PAN", "DRIVING_LICENCE", "UTILITY_BILL"}
ALLOWED_MIME = {"application/pdf", "image/png", "image/jpeg"}
MAX_UPLOAD = 2 * 1024 * 1024


class AddressIn(BaseModel):
    line1: str = Field(min_length=3, max_length=120, pattern=r"^[^<>]*$")
    line2: str | None = Field(default=None, max_length=120, pattern=r"^[^<>]*$")
    city: str = Field(min_length=2, max_length=60, pattern=r"^[^<>]*$")
    state: str = Field(min_length=2, max_length=60, pattern=r"^[^<>]*$")
    postal_code: str = Field(pattern=r"^\d{6}$")
    country: str = Field(default="IN", pattern=r"^[A-Z]{2}$")


class CustomerIn(BaseModel):
    first_name: str = Field(pattern=NAME_RE)
    last_name: str = Field(pattern=NAME_RE)
    email: Email
    phone: str = Field(pattern=r"^\+?\d{10,13}$")
    date_of_birth: date
    national_id: str = Field(pattern=r"^[A-Z]{5}\d{4}[A-Z]$")  # PAN-style, synthetic
    monthly_income: StrictInt = Field(default=0, ge=0, le=10**12)  # minor units
    address: AddressIn
    password: str

    @field_validator("email")
    @classmethod
    def lower(cls, v):
        return v.lower()


class RejectIn(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


def age_on(dob: date, today: date) -> int:
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


async def load_customer_for(user: dict, customer_id: str, staff_ok: bool = True, auditor_ok: bool = False) -> dict:
    cust = await get_db().customers.find_one({"_id": customer_id})
    if not cust:
        raise err(404, "CUSTOMER_NOT_FOUND", "Customer not found")
    roles = set(user["roles"])
    if user.get("customer_id") == customer_id:
        return cust
    if (staff_ok and roles & set(STAFF)) or (auditor_ok and "AUDITOR" in roles):
        return cust
    raise err(403, "FORBIDDEN", "You cannot access this customer")


@router.post("", status_code=201)
async def register(body: CustomerIn):
    db = get_db()
    if age_on(body.date_of_birth, clock.now().date()) < 18:
        raise err(422, "UNDERAGE", "Customer must be at least 18 years old")
    validate_password_policy(body.password)
    if await db.customers.find_one({"$or": [{"email": body.email}, {"national_id": body.national_id, "date_of_birth": body.date_of_birth.isoformat()}]}):
        await audit("CUSTOMER_DUPLICATE_DETECTED", actor_id=None, outcome="FAILURE", details={"email": body.email})
        raise err(409, "DUPLICATE_CUSTOMER", "A customer with these details already exists")
    cid, uid = new_id(), new_id()
    customer = {"_id": cid, "user_id": uid, "first_name": body.first_name, "last_name": body.last_name,
                "email": body.email, "phone": body.phone, "date_of_birth": body.date_of_birth.isoformat(),
                "national_id": body.national_id, "monthly_income": body.monthly_income,
                "address": body.address.model_dump(), "status": "PENDING_KYC", "kyc_status": "NOT_SUBMITTED",
                "created_at": clock.now(), "approved_by": None, "rejection_reason": None}
    user = {"_id": uid, "username": body.email, "password_hash": hash_password(body.password),
            "roles": ["CUSTOMER"], "customer_id": cid, "status": "ACTIVE", "failed_attempts": 0,
            "locked_until": None, "created_at": clock.now()}
    try:
        await db.customers.insert_one(customer)
        await db.users.insert_one(user)
    except DuplicateKeyError:
        await db.customers.delete_one({"_id": cid})
        raise err(409, "DUPLICATE_CUSTOMER", "A customer with these details already exists")
    await audit("CUSTOMER_REGISTERED", actor_id=uid, actor_username=body.email, entity_type="customer", entity_id=cid)
    return {**clean(customer, drop=("national_id",)), "user_id": uid}


@router.get("/me")
async def my_profile(user: dict = Depends(current_user)):
    if not user.get("customer_id"):
        raise err(404, "CUSTOMER_NOT_FOUND", "No customer profile for this user")
    return clean(await get_db().customers.find_one({"_id": user["customer_id"]}), drop=("national_id",))


@router.get("/{customer_id}")
async def get_customer(customer_id: str, user: dict = Depends(current_user)):
    cust = await load_customer_for(user, customer_id, auditor_ok=True)
    return clean(cust, drop=("national_id",))


@router.post("/{customer_id}/kyc-documents", status_code=201)
async def upload_kyc(customer_id: str, document_type: str = Form(...), file: UploadFile = File(...),
                     user: dict = Depends(current_user)):
    db = get_db()
    cust = await load_customer_for(user, customer_id)
    if document_type not in DOC_TYPES:
        raise err(422, "INVALID_DOCUMENT_TYPE", f"document_type must be one of {sorted(DOC_TYPES)}")
    if file.content_type not in ALLOWED_MIME:
        raise err(415, "UNSUPPORTED_FILE_TYPE", "Only PDF, PNG or JPEG files are accepted")
    content = await file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise err(413, "FILE_TOO_LARGE", "File exceeds 2 MB")
    if not content:
        raise err(422, "EMPTY_FILE", "File is empty")
    doc = {"_id": new_id(), "customer_id": customer_id, "document_type": document_type,
           "filename": (file.filename or "upload")[:100].replace("<", "").replace(">", ""),
           "content_type": file.content_type, "size": len(content), "sha256": hashlib.sha256(content).hexdigest(),
           "status": "SUBMITTED", "uploaded_at": clock.now()}
    await db.kyc_documents.insert_one(doc)
    await db.customers.update_one({"_id": customer_id}, {"$set": {"kyc_status": "KYC_SUBMITTED"}})
    await audit("KYC_DOCUMENT_UPLOADED", actor_id=user["_id"], entity_type="customer", entity_id=customer_id,
                details={"document_type": document_type, "size": len(content)})
    return clean(doc)


@router.get("/{customer_id}/kyc-documents")
async def list_kyc(customer_id: str, user: dict = Depends(current_user)):
    await load_customer_for(user, customer_id, auditor_ok=True)
    docs = await get_db().kyc_documents.find({"customer_id": customer_id}).to_list(100)
    return {"items": [clean(d) for d in docs]}


async def _create_account(customer_id: str, account_type: str = "SAVINGS") -> dict:
    db = get_db()
    for _ in range(5):
        number = "EDB" + "".join(random.choice("0123456789") for _ in range(12))
        acc = {"_id": new_id(), "account_number": number, "customer_id": customer_id, "account_type": account_type,
               "status": "ACTIVE", "balance": 0, "currency": "INR", "ifsc": "EDBL0000001", "hold_amount": 0,
               "is_system": False, "created_at": clock.now()}
        try:
            await db.accounts.insert_one(acc)
            return acc
        except DuplicateKeyError:
            continue
    raise err(500, "ACCOUNT_NUMBER_GENERATION_FAILED", "Could not allocate account number")


@router.post("/{customer_id}/approve")
async def approve(customer_id: str, user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    cust = await db.customers.find_one({"_id": customer_id})
    if not cust:
        raise err(404, "CUSTOMER_NOT_FOUND", "Customer not found")
    if cust["status"] == "ACTIVE":
        raise err(409, "ALREADY_APPROVED", "Customer is already approved")
    if await db.kyc_documents.count_documents({"customer_id": customer_id}) == 0:
        raise err(409, "KYC_INCOMPLETE", "At least one KYC document is required")
    await db.customers.update_one({"_id": customer_id}, {"$set": {
        "status": "ACTIVE", "kyc_status": "VERIFIED", "approved_by": user["_id"], "rejection_reason": None}})
    await db.kyc_documents.update_many({"customer_id": customer_id}, {"$set": {"status": "VERIFIED"}})
    account = await _create_account(customer_id)
    await audit("CUSTOMER_APPROVED", actor_id=user["_id"], actor_username=user["username"], entity_type="customer", entity_id=customer_id)
    return {"customer": clean(await db.customers.find_one({"_id": customer_id}), drop=("national_id",)),
            "default_account": clean(account)}


@router.post("/{customer_id}/reject")
async def reject(customer_id: str, body: RejectIn, user: dict = Depends(require_roles(*STAFF))):
    db = get_db()
    cust = await db.customers.find_one({"_id": customer_id})
    if not cust:
        raise err(404, "CUSTOMER_NOT_FOUND", "Customer not found")
    await db.customers.update_one({"_id": customer_id}, {"$set": {"status": "REJECTED", "kyc_status": "REJECTED", "rejection_reason": body.reason}})
    await audit("CUSTOMER_REJECTED", actor_id=user["_id"], actor_username=user["username"], entity_type="customer", entity_id=customer_id, details={"reason": body.reason})
    return clean(await db.customers.find_one({"_id": customer_id}), drop=("national_id",))
