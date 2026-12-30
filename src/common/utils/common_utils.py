import asyncio
import gzip
import hashlib
import shutil
from datetime import UTC, datetime
from mimetypes import guess_type
from pathlib import Path, PureWindowsPath
from typing import BinaryIO

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.app.erros.resource_erros import ResourceNotFoundError
from src.gateways.minio_gateway import MinioGateway


def get_utcnow() -> datetime:
    return datetime.now(UTC)


def calculate_file_sha256(file: BinaryIO) -> str:
    """计算文件的 SHA256 哈希值"""
    file.seek(0)
    try:
        return hashlib.file_digest(file, "sha256").hexdigest()
    finally:
        file.seek(0)


async def upload_file(session: AsyncSession, upload: UploadFile) -> int:
    """按内容去重上传到 MinIO，登记文件并返回 ID，事务由调用方管理。"""
    # ORM 模型依赖本模块的 get_utcnow，延迟导入以避免循环依赖。
    from src.app.models.files import File

    filename = PureWindowsPath(upload.filename or "").name
    if not filename.strip() or len(filename) > 255:
        raise ValueError("文件名不能为空，且不能超过 255 个字符")
    if upload.size is None or upload.size <= 0:
        raise ValueError("上传文件不能为空")

    sha256 = await asyncio.to_thread(calculate_file_sha256, upload.file)
    object_key = f"objects/{sha256[:2]}/{sha256}"
    content_type = guess_type(filename)[0] or "application/octet-stream"

    await MinioGateway().upload_if_absent(
        object_name=object_key,
        file=upload.file,
        size=upload.size,
        content_type=content_type,
    )

    record = File(
        filename=filename,
        sha256=sha256,
        size_bytes=upload.size,
        content_type=content_type,
        storage_type="minio",
        object_key=object_key,
    )
    session.add(record)
    await session.flush()
    return record.id


async def get_file_id(session: AsyncSession, resource_id: int) -> int:
    """查询资料当前关联的文件 ID，调用方负责校验资料访问权限。"""
    from src.app.models.resources import Resource

    stmt = select(Resource.file_id).where(Resource.id == resource_id)
    file_id = await session.scalar(stmt)
    if file_id is None:
        raise ResourceNotFoundError("资料不存在")
    return file_id


def decompress_gzip(archive_path: Path, output_path: Path) -> None:
    """将 GZIP 压缩文件解压到指定路径"""

    with (
        gzip.open(archive_path, "rb") as source,
        output_path.open("wb") as output,
    ):
        shutil.copyfileobj(source, output, length=1024 * 1024)
