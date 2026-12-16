import hashlib
from datetime import UTC, datetime
from typing import BinaryIO


def get_utcnow() -> datetime:
    return datetime.now(UTC)

def calculate_file_sha256(file: BinaryIO) -> str:
    """计算文件的 SHA256 哈希值"""
    file.seek(0)
    try:
        return hashlib.file_digest(file, "sha256").hexdigest()
    finally:
        file.seek(0)