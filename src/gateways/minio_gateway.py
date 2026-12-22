
import asyncio
from pathlib import Path
from typing import BinaryIO, AsyncIterator
from minio.helpers import ObjectWriteResult

from src.common.config.settings import get_settings
from src.infra.minio_db.minio_client import get_minio_client

from weakref import WeakValueDictionary
from minio.error import S3Error


class MinioGateway:
    _upload_locks: WeakValueDictionary[
        tuple[str, str], asyncio.Lock
    ] = WeakValueDictionary()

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


    async def object_exists(self, object_name: str) -> bool:
        """判断 MinIO 中是否存在指定对象"""

        try:
            await asyncio.to_thread(
                self._client.stat_object,
                bucket_name=self._bucket_name,
                object_name=object_name,
            )
        except S3Error as exc:
            if exc.code == "NoSuchKey":
                return False

            raise

        return True

    async def upload_if_absent(
        self,
        object_name: str,
        file: BinaryIO,
        size: int,
        content_type: str,
    ) -> bool:
        """对象不存在时上传，返回本次是否实际执行了上传"""

        # 1. 生成锁的唯一标识
        key = (self._bucket_name, object_name)

        # 2. 获取或创建对象对应的锁
        lock = self._upload_locks.setdefault(
            key,
            asyncio.Lock()
        )

        # 3. 获取锁并执行文件去重
        async with lock:

            # 4. 对象已存在，直接复用
            if await self.object_exists(object_name):
                return False

            # 5. 对象不存在，创建上传任务
            upload_task = asyncio.create_task(
                self.upload_file(
                    object_name=object_name,
                    file=file,
                    size=size,
                    content_type=content_type,
                )
            )

            # 6. 等待上传完成
            try:
                await asyncio.shield(upload_task)
            except asyncio.CancelledError:
                await asyncio.gather(upload_task, return_exceptions=True)
                raise

            return True