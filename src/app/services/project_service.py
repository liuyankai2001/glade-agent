from base64 import b64decode, urlsafe_b64encode
from pathlib import PureWindowsPath
from typing import Self

from fastapi import UploadFile
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import and_, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.app.erros.resource_erros import (
    ResourceChangedError,
    ResourceNotFoundError,
)
from src.app.models.enums import ResourceCategory, ResourceSource, TaskStatus
from src.app.models.files import File
from src.app.models.projects import Project
from src.app.models.resources import Resource
from src.app.models.tasks import Task
from src.app.schemas import (
    ChangeProjectFileRequest,
    CreateProjectRequest,
    ProjectDetail,
    ProjectFileSlot,
    ProjectFileSummary,
    ProjectListData,
    ProjectSummary,
)
from src.common.utils.common_utils import get_utcnow, upload_file


class InvalidProjectCursor(ValueError):
    """项目列表游标无效。"""


class _ProjectCursor(BaseModel):
    """上一页最后一个项目的排序位置。"""

    updated_at: AwareDatetime
    id: int = Field(gt=0, le=2**63 - 1)

    def encode(self) -> str:
        """生成游标字符串"""

        raw = self.model_dump_json().encode()
        return urlsafe_b64encode(raw).decode()

    @classmethod
    def decode(cls, cursor: str) -> Self:
        """解析游标字符串"""

        try:
            raw = b64decode(
                cursor,
                altchars=b"-_",
                validate=True,
            )

            return cls.model_validate_json(raw, strict=True)

        except ValueError as exc:
            raise InvalidProjectCursor("项目列表游标无效") from exc


class ProjectService:

    def __init__(self, session: AsyncSession):
        self._session = session

    async def list_projects(
        self,
        owner_id: int,
        cursor: str | None = None,
        limit: int = 30,
    ) -> ProjectListData:
        """分页查询当前用户未删除的项目。"""

        # 1. 只查询项目摘要
        stmt = select(
            Project.id,
            Project.name,
            Project.created_at,
            Project.updated_at,
        ).where(
            Project.owner_id == owner_id,
            Project.is_deleted.is_(False),
        )

        # 2. 添加游标查询条件
        if cursor is not None:
            pos = _ProjectCursor.decode(cursor)

            stmt = stmt.where(
                tuple_(Project.updated_at, Project.id)
                < (pos.updated_at, pos.id)
            )

        # 3. 添加排序和查询数量
        stmt = stmt.order_by(
            Project.updated_at.desc(),
            Project.id.desc(),
        ).limit(limit + 1)

        # 4. 执行数据库查询
        async with self._session.begin():
            result = await self._session.execute(stmt)
            rows = result.all()

        # 5. 生成下一页游标
        next_cursor = None

        if len(rows) > limit:
            rows = rows[:limit]
            last = rows[-1]

            next_cursor = _ProjectCursor(
                updated_at=last.updated_at,
                id=last.id,
            ).encode()

        # 6. 组装项目摘要
        items = [
            ProjectSummary(
                id=str(row.id),
                name=row.name,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ]

        # 7. 返回项目列表
        return ProjectListData(
            items=items,
            next_cursor=next_cursor,
        )

    async def get_project(
        self,
        owner_id: int,
        project_id: int,
    ) -> ProjectDetail | None:
        """查询当前用户未删除的项目及其文件摘要。"""

        async with self._session.begin():
            return await self._get_project_detail(owner_id, project_id)

    async def _get_project_detail(
        self,
        owner_id: int,
        project_id: int,
    ) -> ProjectDetail | None:
        """在调用方的事务中读取项目详情。"""

        # 显示名取自项目快照，原始文件名和大小取自各自的文件记录。
        gem_file = aliased(File)
        medium_file = aliased(File)
        stmt = (
            select(
                Project.id,
                Project.name,
                Project.created_at,
                Project.updated_at,
                Project.gem_file_id,
                Project.gem_name,
                gem_file.filename.label("gem_filename"),
                gem_file.size_bytes.label("gem_size_bytes"),
                Project.medium_file_id,
                Project.medium_name,
                medium_file.filename.label("medium_filename"),
                medium_file.size_bytes.label("medium_size_bytes"),
            )
            .join(gem_file, Project.gem_file_id == gem_file.id)
            .join(medium_file, Project.medium_file_id == medium_file.id)
            .where(
                Project.id == project_id,
                Project.owner_id == owner_id,
                Project.is_deleted.is_(False),
            )
        )

        result = await self._session.execute(stmt)
        row = result.one_or_none()

        if row is None:
            return None

        return ProjectDetail(
            id=str(row.id),
            name=row.name,
            created_at=row.created_at,
            updated_at=row.updated_at,
            gem=ProjectFileSummary(
                file_id=row.gem_file_id,
                name=row.gem_name,
                filename=row.gem_filename,
                size_bytes=row.gem_size_bytes,
            ),
            medium=ProjectFileSummary(
                file_id=row.medium_file_id,
                name=row.medium_name,
                filename=row.medium_filename,
                size_bytes=row.medium_size_bytes,
            ),
        )

    async def create_project(
        self,
        owner_id: int,
        request: CreateProjectRequest,
    ) -> ProjectSummary:
        """创建项目"""

        async with self._session.begin():

            # 1. 获取 GEM 模型
            gem_id, gem_name = await self._resolve_project_file(
                owner_id=owner_id,
                category=ResourceCategory.GEM,
                resource_id=request.gem_resource_id,
                file_id=request.gem_file_id,
                upload=request.gem_file,
            )

            # 2. 获取培养基
            medium_id, medium_name = await self._resolve_project_file(
                owner_id=owner_id,
                category=ResourceCategory.MEDIUM,
                resource_id=request.medium_resource_id,
                file_id=request.medium_file_id,
                upload=request.medium_file,
            )

            # 3. 创建项目对象
            project = Project(
                owner_id=owner_id,
                name=request.name or "默认项目名称",
                gem_file_id=gem_id,
                gem_name=gem_name,
                medium_file_id=medium_id,
                medium_name=medium_name,
            )

            # 4. 写入数据库
            self._session.add(project)
            await self._session.flush()

            # 5. 组装项目摘要
            summary = ProjectSummary(
                id=str(project.id),
                name=project.name,
                created_at=project.created_at,
                updated_at=project.updated_at,
            )

        # 6. 返回项目摘要
        return summary

    async def rename_project(
        self,
        owner_id: int,
        project_id: int,
        name: str,
    ) -> ProjectSummary | None:
        """修改当前用户未删除的项目名称，返回项目摘要。"""

        stmt = (
            select(Project)
            .where(
                Project.id == project_id,
                Project.owner_id == owner_id,
                Project.is_deleted.is_(False),
            )
            .with_for_update()
        )

        async with self._session.begin():
            project = await self._session.scalar(stmt)
            if project is None:
                return None

            # 名称变化时由 ORM 自动更新 updated_at，原名提交不改变排序。
            if project.name != name:
                project.name = name
                await self._session.flush()

            return ProjectSummary(
                id=str(project.id),
                name=project.name,
                created_at=project.created_at,
                updated_at=project.updated_at,
            )

    async def change_project_file(
        self,
        owner_id: int,
        project_id: int,
        slot: ProjectFileSlot,
        request: ChangeProjectFileRequest,
    ) -> ProjectDetail | None:
        """更换项目中的一份资料，返回更新后的完整项目详情。"""

        stmt = (
            select(Project)
            .where(
                Project.id == project_id,
                Project.owner_id == owner_id,
                Project.is_deleted.is_(False),
            )
            .with_for_update()
        )

        async with self._session.begin():
            project = await self._session.scalar(stmt)
            if project is None:
                return None

            file_id, name = await self._resolve_project_file(
                owner_id=owner_id,
                category=ResourceCategory(slot),
                resource_id=request.resource_id,
                file_id=request.file_id,
                upload=request.file,
            )

            if slot == "gem":
                project.gem_file_id, project.gem_name = file_id, name
            else:
                project.medium_file_id, project.medium_name = file_id, name

            # 两个字段的值都未变化时，ORM 不会发出 UPDATE，updated_at 保持原值。
            await self._session.flush()
            return await self._get_project_detail(owner_id, project_id)

    async def delete_project(
        self,
        owner_id: int,
        project_id: int,
    ) -> bool:
        """逻辑删除当前用户的项目，并取消项目中未完成的任务。"""

        async with self._session.begin():
            stmt = (
                update(Project)
                .where(
                    Project.id == project_id,
                    Project.owner_id == owner_id,
                    Project.is_deleted.is_(False),
                )
                .values(is_deleted=True)
                .returning(Project.id)
            )
            deleted_id = await self._session.scalar(stmt)
            if deleted_id is None:
                return False

            stmt = (
                update(Task)
                .where(
                    Task.owner_id == owner_id,
                    Task.project_id == project_id,
                    Task.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
                )
                .values(
                    status=TaskStatus.CANCELLED.value,
                    finished_at=get_utcnow(),
                )
            )
            await self._session.execute(stmt)

        return True

    async def _resolve_project_file(
        self,
        owner_id: int,
        category: ResourceCategory,
        resource_id: int | None,
        file_id: int | None,
        upload: UploadFile | None,
    ) -> tuple[int, str]:
        """获取项目文件 ID 和显示名称"""

        # 1. 处理本地上传文件
        if upload is not None:

            if resource_id is not None or file_id is not None:
                raise ValueError("同一项不能同时上传文件和选择资料库文件")

            new_id = await upload_file(
                self._session,
                upload,
            )

            filename = PureWindowsPath(upload.filename or "").name

            return new_id, filename

        # 2. 检查资料库文件参数
        if resource_id is None or file_id is None:
            raise ValueError("请选择完整的资料库文件或上传本地文件")

        # 3. 查询用户有权访问的资料
        stmt = (
            select(
                Resource.file_id,
                Resource.category,
                Resource.name,
                File.filename,
            )
            .join(File, Resource.file_id == File.id)
            .where(
                Resource.id == resource_id,

                or_(
                    Resource.source == ResourceSource.SYSTEM,

                    and_(
                        Resource.source == ResourceSource.PERSONAL,
                        Resource.owner_id == owner_id,
                    ),
                ),

                File.storage_type == "minio",
                File.object_key != "",
            )
        )

        # 4. 执行查询
        result = await self._session.execute(stmt)
        row = result.one_or_none()

        # 5. 检查查询结果
        if row is None:
            raise ResourceNotFoundError("资料不存在或无权访问")

        if row.file_id != file_id:
            raise ResourceChangedError("资料已更换，请重新选择")

        if row.category != category:
            raise ValueError("资料分类不匹配")

        # 6. 获取资料显示名称
        name = (row.name or "").strip() or row.filename

        return row.file_id, name
