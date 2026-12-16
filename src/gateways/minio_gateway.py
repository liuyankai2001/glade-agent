
import asyncio
from pathlib import Path
from typing import BinaryIO, AsyncIterator
from minio.helpers import ObjectWriteResult

from src.common.config.settings import get_settings
from src.infra.minio_db.minio_client import get_minio_client


class MinioGateway:

    def __init__(self):
        self._client = get_minio_client()
        self._bucket_name = get_settings().minio_bucket_name

    async def upload_file(self,object_name:str,file: BinaryIO,size: int,content_type: str)->ObjectWriteResult:
        result = await asyncio.to_thread(
            self._client.put_object,
            bucket_name=self._bucket_name,
            object_name=object_name,
            data=file,
            length=size,
            content_type=content_type
        )

        return result

    async def download_file(
        self,
        object_name: str,
        file_path: str | Path
    ) -> Path:
        """下载MinIO中的文件到本地"""

        file_path = Path(file_path)

        await asyncio.to_thread(
            self._client.fget_object,
            bucket_name=self._bucket_name,
            object_name=object_name,
            file_path=str(file_path)
        )

        return file_path

    async def download_stream(
            self,
            object_name: str,
            chunk_size: int = 1024 * 1024
    ) -> AsyncIterator[bytes]:
        """从 MinIO 分块读取文件内容"""

        response = await asyncio.to_thread(
            self._client.get_object,
            bucket_name=self._bucket_name,
            object_name=object_name
        )
        try:
            while True:
                chunk = await asyncio.to_thread(
                    response.read,
                    chunk_size
                )

                if not chunk:
                    break

                yield chunk

        finally:
            response.close()
            response.release_conn()