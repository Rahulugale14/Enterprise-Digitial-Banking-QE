import random
import re
import uuid
from datetime import datetime

from app.core import clock


def new_id() -> str:
    return str(uuid.uuid4())


def clean(doc: dict | None, drop: tuple = ()) -> dict | None:
    """Mongo doc -> API dict: _id->id, datetimes->ISO strings, internal fields dropped."""
    if doc is None:
        return None
    out = {}
    for k, v in doc.items():
        if k in drop or k in ("password_hash", "otp_hash", "otp_plain", "token_hash"):
            continue
        key = "id" if k == "_id" else k
        if isinstance(v, datetime):
            out[key] = clock.iso(v)
        elif isinstance(v, dict):
            out[key] = clean(v)
        else:
            out[key] = v
    return out


def gen_reference(prefix: str = "TXN") -> str:
    return f"{prefix}{clock.now().strftime('%y%m%d')}{random.randint(0, 10**9 - 1):09d}"


def luhn_complete(partial: str) -> str:
    digits = [int(c) for c in partial]
    total = 0
    for i, d in enumerate(reversed(digits)):
        if i % 2 == 0:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return partial + str((10 - total % 10) % 10)


SAFE_TEXT = re.compile(r"^[^<>]*$")
