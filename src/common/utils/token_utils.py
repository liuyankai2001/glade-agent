import jwt
from hashlib import sha256
from datetime import datetime
from src.common.config.settings import get_settings

def hash_refresh_token(refresh_token: str) -> str:
    return sha256(refresh_token.encode("utf-8")).hexdigest()




def create_access_token(user_id: int, expires_at: datetime) -> str:
    settings = get_settings()
    return jwt.encode(
        {"sub": str(user_id), "exp": expires_at},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )