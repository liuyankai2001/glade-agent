import asyncio
from contextlib import aclosing
from mimetypes import guess_type
from typing import AsyncIterator

from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text, func, or_, and_, delete

from src.app.erros.resource_erros import (
    ResourceNotFoundError,
    ResourceChangedError,
    ResourcePreviewError
)

from src.app.schemas import ResourceListData, ResourceListItem
from src.app.models.files import File
from src.common.utils.common_utils import calculate_file_sha256
from src.app.models.enums import ResourceCategory
from src.gateways.minio_gateway import MinioGateway
from src.app.models.resources import Resource
from src.app.models.enums import ResourceCategory, ResourceSource
from io import BytesIO


TEXT_CATEGORIES = {
    ResourceCategory.PROTEIN.value,
    ResourceCategory.PROMOTER.value,
    ResourceCategory.TERMINATOR.value,
    ResourceCategory.RBS.value,
    ResourceCategory.REPLICATION.value,
    ResourceCategory.RESISTANCE.value,
    ResourceCategory.GAP.value
}

class ResourcesService:

    def __init__(self, session: AsyncSession, minio_gateway: MinioGateway):
        self._session = session
        self._minio_gateway = minio_gateway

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
                await self._minio_gateway.upload_file(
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

    async def get_resource_content(
            self,
            user_id: int,
            resource_id: int,
            file_id: int
    ) -> str:

        # 1. 查询资料及其关联的文件信息
        stmt = (
            select(
                Resource.id,
                Resource.file_id,
                Resource.category,
                Resource.source,
                File.filename,
                File.size_bytes,
                File.content_type,
                File.storage_type,
                File.object_key
            )
            .join(File, Resource.file_id == File.id)
            .where(
                Resource.id == resource_id,
                or_(
                    Resource.source == ResourceSource.SYSTEM,
                    and_(
                        Resource.source == ResourceSource.PERSONAL,
                        Resource.owner_id == user_id
                    )
                )
            )
        )

        async with self._session.begin():
            result = await self._session.execute(stmt)
            row = result.mappings().one_or_none()

        if row is None:
            raise ResourceNotFoundError()

        # 2. 校验文件是否已被替换
        if row["file_id"] != file_id:
            raise ResourceChangedError()

        # 3. 校验资料分类是否支持内容预览
        preview_categories = {
            ResourceCategory.PROTEIN.value,
            ResourceCategory.PROMOTER.value,
            ResourceCategory.TERMINATOR.value,
            ResourceCategory.RBS.value,
            ResourceCategory.REPLICATION.value,
            ResourceCategory.RESISTANCE.value,
            ResourceCategory.GAP.value
        }

        if row["category"] not in preview_categories:
            raise ResourcePreviewError("该资料分类不支持内容预览！")

        # 4. 校验文件大小是否超过预览限制
        max_preview_size = 10 * 1024

        if row["size_bytes"] > max_preview_size:
            raise ResourcePreviewError("文件大小超过 10 KB，暂不支持预览！")

        # 5. 从 MinIO 中读取文件内容
        if row["storage_type"] != "minio" or not row["object_key"]:
            raise ResourcePreviewError("该资料暂不支持预览！")

        content = bytearray()

        async with aclosing(
                self._minio_gateway.download_stream(
                    object_name=row["object_key"],
                    chunk_size=4096
                )
        ) as stream:
            async for chunk in stream:
                # 校验实际读取的文件大小
                if len(content) + len(chunk) > max_preview_size:
                    raise ResourcePreviewError("文件大小超过 10 KB，暂不支持预览！")

                content.extend(chunk)

        # 校验文件是否完整
        if len(content) != row["size_bytes"]:
            raise ResourcePreviewError("文件大小与记录不一致，暂不支持预览！")

        # 6. 将字节数据解码为 UTF-8 文本
        try:
            content_text = content.decode("utf-8-sig")
        except UnicodeDecodeError as e:
            raise ResourcePreviewError("文件不是有效的 UTF-8 文本，无法预览！") from e

        # 检查是否包含空字符
        if "\x00" in content_text:
            raise ResourcePreviewError("文件包含异常字符，无法预览！")

        return content_text

    async def update_resource(
            self,
            user_id: int,
            resource_id: int,
            name: str | None = None,
            sequence: str | None = None,
            note: str | None = None,
            file_id: int | None = None
    ) -> None:

        # 1. 查询当前用户的个人资料
        stmt = select(Resource).where(
            Resource.id == resource_id,
            Resource.owner_id == user_id,
            Resource.source == ResourceSource.PERSONAL
        )

        # 修改正文时，仅匹配支持文本编辑的分类
        if sequence is not None:
            stmt = stmt.where(Resource.category.in_(TEXT_CATEGORIES))

        async with self._session.begin():

            # 2. 获取资料并加行锁
            resource = await self._session.scalar(
                stmt.with_for_update()
            )

            if resource is None:
                raise ResourceNotFoundError()

            if sequence is not None and resource.file_id != file_id:
                raise ResourceChangedError()

            # 3. 修改资料名称和备注
            if name is not None:
                resource.name = name.strip()

            if note is not None:
                resource.note = note.strip()

            # 4. 如果没有修改序列，直接结束
            if sequence is None:
                return

            # 5. 查询原文件记录
            old_file = await self._session.get(File, resource.file_id)

            if old_file is None:
                raise ResourceNotFoundError()

            # 6. 将文本转换为字节并计算 SHA256
            data = sequence.encode("utf-8")

            with BytesIO(data) as stream:
                file_sha256 = calculate_file_sha256(stream)

                # 文件内容未发生变化
                if file_sha256 == old_file.sha256:
                    return

                # 7. 获取 PostgreSQL 事务级咨询锁
                lock_id = int(file_sha256[:15], 16)

                await self._session.execute(
                    text("SELECT pg_advisory_xact_lock(:lock_id)"),
                    {"lock_id": lock_id}
                )

                # 8. 查询是否存在相同内容的文件
                stmt = select(File.object_key).where(
                    File.sha256 == file_sha256,
                    File.storage_type == "minio",
                    File.object_key.is_not(None)
                ).limit(1)

                object_key = await self._session.scalar(stmt)

                # 9. 按需上传至 MinIO
                if not object_key:
                    object_key = f"objects/{file_sha256[:2]}/{file_sha256}"

                    await self._minio_gateway.upload_file(
                        object_name=object_key,
                        file=stream,
                        size=len(data),
                        content_type="text/plain"
                    )

            # 10. 新增 files 记录
            new_file = File(
                filename=old_file.filename,
                sha256=file_sha256,
                size_bytes=len(data),
                content_type="text/plain",
                storage_type="minio",
                object_key=object_key
            )

            self._session.add(new_file)
            await self._session.flush()

            # 11. 更新资料关联的文件 ID
            resource.file_id = new_file.id

    async def delete_resource(
            self,
            user_id: int,
            resource_id: int
    ) -> None:

        # 1. 构建删除语句
        stmt = (
            delete(Resource)
            .where(
                Resource.id == resource_id,
                Resource.owner_id == user_id,
                Resource.source == ResourceSource.PERSONAL
            )
            .returning(Resource.id)
        )

        # 2. 开启事务并执行删除
        async with self._session.begin():
            deleted_id = await self._session.scalar(stmt)

            # 3. 判断是否成功删除
            if deleted_id is None:
                raise ResourceNotFoundError()

    async  def download_resource(self,user_id:int,resource_id:int,file_id:int)->tuple[AsyncIterator[bytes],str,int]:
        stmt = (select(File.filename,File.size_bytes,File.object_key,Resource.owner_id,Resource.file_id,Resource.source,File.storage_type)
                .select_from(File)
                .join(Resource,Resource.file_id==File.id)
                .where(or_(Resource.owner_id==user_id,Resource.source == ResourceSource.SYSTEM),Resource.id==resource_id))
        async with self._session.begin():
            row = (await self._session.execute(stmt)).mappings().one_or_none()

        if not row:
            raise ResourceNotFoundError("资料不存在")

        if file_id != row['file_id']:
            raise ResourceChangedError("资料内容已发生变化")

        stream = self._minio_gateway.download_stream(row['object_key'])

        first_chunk = await anext(stream, None)
        if not first_chunk:
            raise RuntimeError("未读取到文件内容")
        async def full_stream() -> AsyncIterator[bytes]:
            async with aclosing(stream):
                yield first_chunk

                async for chunk in stream:
                    yield chunk

        return full_stream(),row["filename"],row["size_bytes"]

    async def copy_resource(
            self,
            user_id: int,
            resource_id: int,
            file_id: int
    ) -> None:

        # 1. 构建系统资料查询语句
        stmt = select(Resource).where(
            Resource.id == resource_id,
            Resource.source == ResourceSource.SYSTEM,
            Resource.owner_id.is_(None)
        )

        # 2. 开启事务，查询系统资料并加共享锁
        async with self._session.begin():

            original = await self._session.scalar(
                stmt.with_for_update(read=True)
            )

            # 3. 判断系统资料是否存在
            if original is None:
                raise ResourceNotFoundError()

            # 4. 判断文件内容是否发生变化
            if original.file_id != file_id:
                raise ResourceChangedError()

            # 5. 创建个人资料副本
            personal_copy = Resource(
                owner_id=user_id,
                source=ResourceSource.PERSONAL,
                file_id=original.file_id,
                category=original.category,
                name=original.name,
                note=original.note
            )

            # 6. 新增个人资料记录
            self._session.add(personal_copy)
