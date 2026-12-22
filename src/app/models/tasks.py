from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.app.models.base import Base
from src.app.models.enums import TaskSource, TaskStatus
from src.common.utils.common_utils import get_utcnow


class Task(Base):
    """各类后台计算共用的任务记录。"""

    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    # 允许在个人资料库中发起任务。项目表落地后再补外键。
    project_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    task_type: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=TaskStatus.QUEUED.value,
        server_default=TaskStatus.QUEUED.value,
    )
    server_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    claim_token: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    next_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    result_data: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=get_utcnow, server_default=func.now(),
    )
    # 由 TaskService 在业务状态变化时更新，续租不改变列表顺序。
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=get_utcnow, server_default=func.now(),
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint(source.in_(list(TaskSource)), name="ck_tasks_source"),
        CheckConstraint(status.in_(list(TaskStatus)), name="ck_tasks_status"),
        CheckConstraint(retry_count >= 0, name="ck_tasks_retry_count"),
        Index("ix_tasks_owner_updated_id", owner_id, updated_at.desc(), id.desc()),
        Index("ix_tasks_project_updated_id", project_id, updated_at.desc(), id.desc()),
        Index(
            "ix_tasks_queued_type_created_id", task_type, created_at, id,
            postgresql_where=status == TaskStatus.QUEUED.value,
        ),
        Index(
            "ix_tasks_running_lease_expires_at", lease_expires_at,
            postgresql_where=status == TaskStatus.RUNNING.value,
        ),
        Index(
            "ix_tasks_queued_next_retry_at", next_retry_at,
            postgresql_where=(status == TaskStatus.QUEUED.value) & next_retry_at.is_not(None),
        ),
    )
