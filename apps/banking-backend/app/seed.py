"""Idempotent seed of system accounts, staff users and a few synthetic demo customers (all fake data)."""
from app.core import clock
from app.core.config import settings
from app.core.db import get_db
from app.core.security import hash_password
from app.core.util import new_id
from app.services.ledger import SYS

STAFF_USERS = [("admin@edb.test", ["ADMIN"]), ("auditor@edb.test", ["AUDITOR"]), ("rm@edb.test", ["RELATIONSHIP_MANAGER"])]


async def seed():
    db = get_db()
    for key, acc_id in SYS.items():
        if not await db.accounts.find_one({"_id": acc_id}):
            await db.accounts.insert_one({"_id": acc_id, "account_number": f"SYSTEM{key}", "customer_id": None,
                                          "account_type": "SYSTEM", "status": "ACTIVE", "balance": 0, "currency": "INR",
                                          "ifsc": "EDBL0000000", "hold_amount": 0, "is_system": True, "created_at": clock.now()})
    for username, roles in STAFF_USERS:
        if not await db.users.find_one({"username": username}):
            await db.users.insert_one({"_id": new_id(), "username": username, "password_hash": hash_password(settings.seed_admin_password),
                                       "roles": roles, "customer_id": None, "status": "ACTIVE", "failed_attempts": 0,
                                       "locked_until": None, "created_at": clock.now()})
