from functools import lru_cache

from src.common.config.settings import get_settings
from minio import Minio


@lru_cache
def get_minio_client()->Minio:
    settings = get_settings()
    return Minio(
        endpoint=settings.minio_endpoint,
        access_key=settings.minio_access_key,
        secret_key=settings.minio_secret_key,
        secure=settings.minio_secure
    )