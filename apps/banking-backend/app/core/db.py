from app.core.config import settings

_db = None


def get_db():
    return _db


async def init_db():
    global _db
    if settings.mongo_url.startswith("mock://"):
        from mongomock_motor import AsyncMongoMockClient
        client = AsyncMongoMockClient()
    else:
        from motor.motor_asyncio import AsyncIOMotorClient
        client = AsyncIOMotorClient(settings.mongo_url)
    _db = client[settings.mongo_db]
    await ensure_indexes(_db)
    return _db


async def ensure_indexes(db):
    await db.users.create_index("username", unique=True)
    await db.customers.create_index("email", unique=True)
    await db.customers.create_index([("national_id", 1), ("date_of_birth", 1)], unique=True)
    await db.accounts.create_index("account_number", unique=True)
    await db.accounts.create_index("customer_id")
    await db.transactions.create_index("reference", unique=True)
    await db.transactions.create_index("source_account_id")
    await db.ledger.create_index("transaction_id")
    await db.ledger.create_index("account_id")
    await db.idempotency.create_index([("customer_id", 1), ("key", 1)], unique=True)
    await db.beneficiaries.create_index(
        [("customer_id", 1), ("account_number", 1), ("ifsc", 1)], unique=True)
    await db.audit_logs.create_index("created_at")
    await db.refresh_tokens.create_index("token_hash", unique=True)
