"""Controllable clock so tests can move through cooling periods, FD maturity, lockout expiry, token expiry."""
from datetime import datetime, timedelta, timezone

_offset = timedelta(0)


def now() -> datetime:
    """Naive UTC datetime (what Mongo stores) shifted by the test offset."""
    return datetime.now(timezone.utc).replace(tzinfo=None) + _offset


def advance(seconds: int) -> None:
    global _offset
    _offset += timedelta(seconds=seconds)


def reset() -> None:
    global _offset
    _offset = timedelta(0)


def offset_seconds() -> int:
    return int(_offset.total_seconds())


def iso(dt: datetime | None) -> str | None:
    return None if dt is None else dt.replace(microsecond=0).isoformat() + "Z"
