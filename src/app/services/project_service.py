from base64 import b64decode, urlsafe_b64encode
from typing import Self

from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from src.app.models.projects import Project
from src.app.schemas import ProjectListData, ProjectSummary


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