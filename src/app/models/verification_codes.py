from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from src.app.models.enums import VerificationCodeStatus
from src.app.models.users import Base
from src.common.utils.common_utils import get_utcnow


class EmailVerificationCode(Base):
    __tablename__ = "email_verification_codes"
    __table_args__ = (
        UniqueConstraint(
            "email",
            "purpose",
            name="uq_email_verification_codes_email_purpose",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    code: Mapped[str] = mapped_column(String(6), nullable=False)
    create_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=get_utcnow,
    )
    status: Mapped[str] = mapped_column(
        String(10), nullable=False, default=VerificationCodeStatus.SENDING.value,
    )
    user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=True,
    )