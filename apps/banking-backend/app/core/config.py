"""Central configuration. Every tunable that tests need to control lives here and comes from env."""
import os
from dataclasses import dataclass


def _b(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    mongo_url: str = os.getenv("MONGO_URL", "mock://")  # "mock://" => in-memory mongomock (sandbox)
    mongo_db: str = os.getenv("MONGO_DB", "enterprise_digital_bank")
    jwt_secret: str = os.getenv("JWT_SECRET", "dev-only-secret-change-me-0123456789abcdef")
    access_ttl_seconds: int = int(os.getenv("ACCESS_TTL_SECONDS", "900"))
    refresh_ttl_seconds: int = int(os.getenv("REFRESH_TTL_SECONDS", "86400"))
    mfa_ttl_seconds: int = int(os.getenv("MFA_TTL_SECONDS", "300"))
    otp_max_attempts: int = int(os.getenv("OTP_MAX_ATTEMPTS", "3"))
    otp_fixed_code: str = os.getenv("OTP_FIXED_CODE", "")  # dev convenience only
    lockout_threshold: int = int(os.getenv("LOCKOUT_THRESHOLD", "5"))
    lockout_minutes: int = int(os.getenv("LOCKOUT_MINUTES", "30"))
    login_rate_limit_per_min: int = int(os.getenv("LOGIN_RATE_LIMIT_PER_MIN", "30"))
    beneficiary_cooling_seconds: int = int(os.getenv("BENEFICIARY_COOLING_SECONDS", "1800"))
    daily_transfer_limit: int = int(os.getenv("DAILY_TRANSFER_LIMIT_MINOR", "100000000"))  # 10,00,000.00
    enable_test_support: bool = _b("ENABLE_TEST_SUPPORT", True)
    seed_admin_password: str = os.getenv("SEED_ADMIN_PASSWORD", "Admin#Secure2026")
    seed_user_password: str = os.getenv("SEED_USER_PASSWORD", "Cust#Secure2026")
    serve_frontend_dir: str = os.getenv("FRONTEND_DIST", "")
    currency: str = "INR"


settings = Settings()
