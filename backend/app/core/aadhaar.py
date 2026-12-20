"""Aadhaar format, Verhoeff checksum, and privacy-preserving HMAC helpers.

Safety rules:
1. Raw 12-digit Aadhaar numbers are NEVER persisted in the database or logged.
2. Only a keyed HMAC-SHA256 digest (for duplicate detection) and the last 4 digits
   (for masked display like 'XXXX XXXX 1234') are stored.
3. Numbers must be 12 digits, cannot start with 0 or 1, cannot be all identical
   digits, and must pass the UIDAI Verhoeff checksum.
"""
import hashlib
import hmac
import re

from app.core.config import settings

# UIDAI Verhoeff multiplication, permutation, and inverse tables
_D_TABLE = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)

_P_TABLE = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)


def normalize_aadhaar(raw: str) -> str:
    return re.sub(r"[\s-]+", "", (raw or "").strip())


def verhoeff_validate(digits: str) -> bool:
    if not digits or not digits.isdigit():
        return False
    c = 0
    for idx, ch in enumerate(reversed(digits)):
        c = _D_TABLE[c][_P_TABLE[idx % 8][int(ch)]]
    return c == 0


def validate_aadhaar_format(raw: str) -> tuple[bool, str]:
    digits = normalize_aadhaar(raw)
    if not re.fullmatch(r"\d{12}", digits):
        return False, "Aadhaar number must be exactly 12 digits."
    if digits[0] in {"0", "1"}:
        return False, "Invalid Aadhaar number: cannot start with 0 or 1."
    if len(set(digits)) == 1:
        return False, "Invalid Aadhaar number."
    if not verhoeff_validate(digits):
        return False, "Invalid Aadhaar checksum. Please check the 12-digit number."
    return True, digits


def aadhaar_hmac(digits: str) -> str:
    key = settings.SECRET_KEY.encode("utf-8")
    msg = f"harvestai:aadhaar:{digits}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def mask_aadhaar_last4(last4: str) -> str:
    cleaned = re.sub(r"\D", "", last4 or "")
    if len(cleaned) != 4:
        return ""
    return f"XXXX XXXX {cleaned}"
