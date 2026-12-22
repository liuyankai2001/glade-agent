from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from src.app.models.base import Base
from src.common.utils.common_utils import get_utcnow


class Artifact(Base):
    """任务产物与文件的关联，同一用途可对应多个不同文件。"""

    __tablename__ = "artifacts"
    __table_args__ = (
        UniqueConstraint("task_id", "role", "file_id", name="uq_artifacts_task_role_file"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tasks.id"), nullable=False)
    file_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("files.id"), nullable=False, index=True,
    )
    role: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=get_utcnow, server_default=func.now(),
    )
