from datetime import datetime

from sqlalchemy import (
    BigInteger, Boolean, DateTime, ForeignKey, Index,
    Integer, String, Text, false, func,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.app.models.base import Base
from src.common.utils.common_utils import get_utcnow


class Project(Base):
    """用户项目及当前选用的两份文件。"""

    __tablename__ = "projects"

    # 项目基本信息
    id: Mapped[int] = mapped_column(
        BigInteger,
        primary_key=True,
        autoincrement=True,
    )

    owner_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("users.id"),
        nullable=False,
    )

    name: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
    )

    # GEM 模型
    gem_file_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("files.id"),
        nullable=False,
    )

    gem_name: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    # 培养基
    medium_file_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("files.id"),
        nullable=False,
    )

    medium_name: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    # 时间信息
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=get_utcnow,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=get_utcnow,
        server_default=func.now(),
        onupdate=get_utcnow,
    )

    # 逻辑删除
    is_deleted: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )

    # 项目列表联合索引
    __table_args__ = (
        Index(
            "ix_projects_owner_updated_id",
            owner_id,
            updated_at.desc(),
            id.desc(),
            postgresql_where=is_deleted.is_(False),
        ),
    )