from datetime import datetime

from sqlalchemy import Integer, String, CHAR, BigInteger, Text, DateTime
from sqlalchemy.orm import Mapped,mapped_column

from src.common.utils.common_utils import get_utcnow
from src.app.models.base import Base



class File(Base):

    __tablename__ = "files"

    id:Mapped[int] = mapped_column(Integer,primary_key=True,autoincrement=True)
    filename:Mapped[str] = mapped_column(String(255),nullable=False,comment="文件名(demo.json)")
    sha256:Mapped[str] = mapped_column(CHAR(64),nullable=False,index=True)
    size_bytes:Mapped[int] = mapped_column(BigInteger)
    content_type: Mapped[str] = mapped_column(String(128), nullable=False,comment="文件类型")
    storage_type:Mapped[str] = mapped_column(String(16),default="minio",nullable=True)
    object_key:Mapped[str] = mapped_column(Text,nullable=True,index=True,comment="文件在 MinIO 桶中的存储路径")
    created_at:Mapped[datetime] = mapped_column(DateTime(timezone=True),default=get_utcnow)