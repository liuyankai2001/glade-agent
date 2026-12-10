from datetime import UTC, datetime



def get_utcnow() -> datetime:
    return datetime.now(UTC)


