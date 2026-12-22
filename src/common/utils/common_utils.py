import hashlib
import gzip
import shutil
from pathlib import Path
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




def decompress_gzip(archive_path: Path, output_path: Path) -> None:
    """将 GZIP 压缩文件解压到指定路径"""

    with (
        gzip.open(archive_path, "rb") as source,
        output_path.open("wb") as output,
    ):
        shutil.copyfileobj(source, output, length=1024 * 1024)