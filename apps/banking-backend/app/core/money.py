"""All money is integer minor units (paise). Decimal is used only for rate maths, rounded HALF_UP to a paise."""
from decimal import Decimal, ROUND_HALF_UP, getcontext

getcontext().prec = 40


def to_minor(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def fd_rate_bps(tenure_months: int) -> int:
    if tenure_months < 6:
        return 550
    if tenure_months < 12:
        return 625
    if tenure_months < 36:
        return 700
    return 725


def fd_maturity(principal: int, rate_bps: int, tenure_months: int) -> int:
    """Quarterly compounding: A = P * (1 + r/4) ** (4 * years)."""
    r = Decimal(rate_bps) / Decimal(10000)
    years = Decimal(tenure_months) / Decimal(12)
    amount = Decimal(principal) * (1 + r / 4) ** (4 * years)
    return to_minor(amount)


def emi(principal: int, annual_rate_bps: int, tenure_months: int) -> int:
    r = Decimal(annual_rate_bps) / Decimal(10000) / Decimal(12)
    if r == 0:
        return to_minor(Decimal(principal) / tenure_months)
    f = (1 + r) ** tenure_months
    return to_minor(Decimal(principal) * r * f / (f - 1))


def monthly_interest(outstanding: int, annual_rate_bps: int) -> int:
    return to_minor(Decimal(outstanding) * Decimal(annual_rate_bps) / Decimal(10000) / Decimal(12))
