import asyncio
from mimetypes import guess_type
from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text, func, or_

from src.app.schemas import ResourceListData, ResourceListItem
from src.app.models.files import File
from src.common.utils.common_utils import calculate_file_sha256
from src.app.models.enums import ResourceCategory
from src.gateways.gateway import GateWay
from src.app.models.resources import Resource
from src.app.models.enums import ResourceCategory, ResourceSource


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
        if not file.filename:
            raise ValueError("文件名不能为空")

        if file.size is None or file.size <= 0:
            raise ValueError("上传文件不能为空")

        if not name.strip():
            raise ValueError("资料名称不能为空")

        # 2.计算文件 SHA256
        file_sha256 = await asyncio.to_thread(calculate_file_sha256, file.file)
        # 3.查询数据库是否存在相同内容

        stmt = select(File.object_key).where(
            File.sha256 == file_sha256,
            File.storage_type == "minio",
            File.object_key.is_not(None)
        ).limit(1)

        async with self._session.begin():
            lock_id = int(file_sha256[:15], 16)
            await self._session.execute(
                text("SELECT pg_advisory_xact_lock(:lock_id)"),
                {'lock_id': lock_id}
            )

            existing_object_key = await self._session.scalar(stmt)

            # 4.生成 object_key
            if existing_object_key:
                object_key = existing_object_key
            else:
                object_key = f"objects/{file_sha256[:2]}/{file_sha256}"

            # 5.按需上传至 MinIO
            content_type = guess_type(file.filename)[0] or "application/octet-stream"
            if not existing_object_key:
                await self._gateway.minio_gateway.upload_file(
                    object_name=object_key,
                    file=file.file,
                    size=file.size,
                    content_type=content_type
                )
            # 6. 新增 files 记录
            file_record = File(
                filename=file.filename,
                sha256=file_sha256,
                size_bytes=file.size,
                content_type=content_type,
                storage_type="minio",
                object_key=object_key
            )
            self._session.add(file_record)
            await self._session.flush()

            # 7. 新增 resources 记录
            resource_record = Resource(
                owner_id=user_id,
                file_id=file_record.id,
                category=category.value,
                source=ResourceSource.PERSONAL,
                name=name.strip(),
                note=note.strip()
            )

            self._session.add(resource_record)

    async def list_resources(
            self,
            user_id: int,
            source: ResourceSource,
            category: ResourceCategory | None,
            q: str | None,
            sort: str,
            page: int,
            page_size: int
    ) -> ResourceListData:
        conditions = [Resource.source==source.value]
        if source == ResourceSource.PERSONAL:
            conditions.append(Resource.owner_id == user_id)
            # 如果指定了分类，则按分类筛选
        if category is not None:
            conditions.append(Resource.category == category.value)

        # 2. 统计当前资料库及分类下的资料总数
        async with self._session.begin():

            # 2. 统计当前分类下的资料总数
            stmt = (
                select(func.count())
                .select_from(Resource)
                .where(*conditions)
            )

            scope_total = await self._session.scalar(stmt) or 0

            # 3. 关联 files 表，并构建搜索条件
            stmt = (
                select(
                    Resource.id,
                    Resource.file_id,
                    Resource.source,
                    Resource.category,
                    Resource.updated_at,
                    Resource.name,
                    File.filename,
                    File.size_bytes,
                    Resource.note
                )
                .join(File, Resource.file_id == File.id)
                .where(*conditions)
            )

            # 根据资料名称或原始文件名进行模糊搜索
            keyword = (q or "").strip()

            if keyword:
                stmt = stmt.where(
                    or_(
                        Resource.name.icontains(keyword, autoescape=True),
                        File.filename.icontains(keyword, autoescape=True)
                    )
                )
            # 4. 统计搜索过滤后的资料总数
            if keyword:
                count_stmt = select(func.count()).select_from(stmt.subquery())
                total = await self._session.scalar(count_stmt) or 0
            else:
                total = scope_total

            # 5. 根据 sort 参数进行排序
            if sort == "updated_desc":
                stmt = stmt.order_by(
                    Resource.updated_at.desc(),
                    Resource.id.desc()
                )

            elif sort == "updated_asc":
                stmt = stmt.order_by(
                    Resource.updated_at.asc(),
                    Resource.id.asc()
                )

            elif sort == "name_asc":
                stmt = stmt.order_by(
                    Resource.name.asc().nulls_last(),
                    Resource.id.asc()
                )

            # 6. 分页
            offset = (page - 1) * page_size

            stmt = stmt.offset(offset).limit(page_size)

            # 7. 执行数据库查询
            result = await self._session.execute(stmt)
            rows = result.mappings().all()

            # 8. 组装返回数据
            items = [
                ResourceListItem.model_validate(row)
                for row in rows
            ]

            return ResourceListData(
                items=items,
                total=total,
                scope_total=scope_total,
                page=page,
                page_size=page_size
            )