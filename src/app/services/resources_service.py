import asyncio

from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from src.app.models.files import File
from src.common.utils.common_utils import calculate_file_sha256
from src.app.models.enums import ResourceCategory
from src.gateways.gateway import GateWay


class ResourcesService:

    def __init__(self, session: AsyncSession, gateway: GateWay):
        self._session = session
        self._gateway = gateway

    async def upload_resource(
            self,
            user_id: int,
            file: UploadFile,
            name: str,
            category: ResourceCategory,
            note: str = ""
    ) -> None:
        # 1.校验上传文件
        if not file:
            raise ValueError("上传文件不能为空")

        # 2.计算文件 SHA256
        file_sha256 = await asyncio.to_thread(calculate_file_sha256, file.file)
        # 3.查询数据库是否存在相同内容
        stmt = select(File.object_key).where(
            File.sha256 == file_sha256,
            File.storage_type == "minio",
            File.object_key.is_not(None)
        ).limit(1)

        # 4.生成 object_key

        # 5.按需上传至 MinIO

        # 6.新增 files 记录
        # 7.新增 resources 记录

        # 8.返回资料详情
        pass
