from datetime import datetime, timezone

from sqlalchemy import Integer, String, Enum, BigInteger, Text, DateTime, ForeignKey
from sqlalchemy.orm import Mapped,mapped_column

from src.app.models.enums import ResourceSource
from src.common.utils.common_utils import get_utcnow
from src.app.models.base import Base

class Resource(Base):

    __tablename__ = "resources"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_id:Mapped[int] = mapped_column(BigInteger,ForeignKey("users.id"),nullable=True)
    file_id: Mapped[int] = mapped_column(Integer, ForeignKey("files.id"),nullable=False, index=True)
    category: Mapped[str] = mapped_column(String, nullable=False)
    source:Mapped[str] = mapped_column(String,nullable=False,default=ResourceSource.PERSONAL)
    name: Mapped[str] = mapped_column(String, nullable=True)
    note: Mapped[str] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=get_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=get_utcnow,
        onupdate=get_utcnow
    )