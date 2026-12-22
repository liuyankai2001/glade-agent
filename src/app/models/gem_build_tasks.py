from sqlalchemy import BigInteger, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from src.app.models.base import Base


class GemBuildTask(Base):
    """提交时固定三个文件版本和计算参数，领取任务时再解析对象存储路径。"""

    __tablename__ = "gem_build_tasks"

    task_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tasks.id"), primary_key=True, autoincrement=False,
    )
    model_name: Mapped[str] = mapped_column(String(255), nullable=False)
    reference_model_file_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("files.id"), nullable=False,
    )
    reference_genome_file_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("files.id"), nullable=False,
    )
    target_genome_file_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("files.id"), nullable=False,
    )
    parameters: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True), nullable=True)
