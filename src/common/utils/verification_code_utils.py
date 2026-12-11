import secrets
from datetime import datetime, timedelta
from math import ceil

from src.common.utils.common_utils import get_utcnow


def generate_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def is_expired(create_at: datetime, ttl_seconds: int) -> bool:
    expires_at = create_at + timedelta(seconds=ttl_seconds)
    return get_utcnow() >= expires_at


def retry_after_seconds(create_at: datetime, cooldown_seconds: int) -> int:
    retry_at = create_at + timedelta(seconds=cooldown_seconds)
    remaining_seconds = (retry_at - get_utcnow()).total_seconds()
    return max(0, ceil(remaining_seconds))


if __name__ == '__main__':
    print(generate_code())