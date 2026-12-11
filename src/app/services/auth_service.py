from datetime import timedelta

from sqlalchemy import select, update,or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.infra.postgresql_db.db import logger
from src.app.erros import EmailCodeCooldownError, SendEmailError
from src.app.models.enums import VerificationCodePurpose, VerificationCodeStatus
from src.app.models.verification_codes import EmailVerificationCode
from src.common.config.settings import get_settings
from src.common.utils.common_utils import get_utcnow
from src.common.utils.verification_code_utils import generate_code, retry_after_seconds
from src.infra.mails.smtp import send_email


class AuthService:

    def __init__(self, session: AsyncSession):
        self._session = session

    async def send_register_email_code(self, email: str):
        # 1.校验并规范化邮箱
        email = email.strip()

        # 2.检查冷却，并占住这次发信机会
        code = generate_code()
        now = get_utcnow()
        purpose = VerificationCodePurpose.REGISTER
        values = {
            "code": code,
            "create_at": now,
            "status": VerificationCodeStatus.SENDING,
            "user_id": None
        }
        stmt = (insert(EmailVerificationCode)
                .values(email=email, purpose=purpose, **values)
                .on_conflict_do_update(index_elements=[EmailVerificationCode.email, EmailVerificationCode.purpose],
                                       set_=values,
                                       where=or_(
                                           EmailVerificationCode.status == VerificationCodeStatus.FAILED,
                                           EmailVerificationCode.create_at <= now - timedelta(
                                               seconds=get_settings().cooldown_seconds))
                                       )
                .returning(EmailVerificationCode.id, EmailVerificationCode.create_at)
                )
        # 3.执行插入或更新。如果还在冷却期，就查旧记录的创建时间
        async with self._session.begin():
            result = await self._session.execute(stmt)
            saved = result.one_or_none()
            if not saved:
                result = await self._session.execute(
                    select(EmailVerificationCode.create_at).where(
                        EmailVerificationCode.email == email,
                        EmailVerificationCode.purpose == purpose,
                    )
                )
                remaining = retry_after_seconds(result.scalar_one(), get_settings().cooldown_seconds)
                raise EmailCodeCooldownError(remaining)

        record_id, create_at = saved

        # 4.发邮件
        final_status = VerificationCodeStatus.FAILED
        try:
            await send_email(email, "GLADE 注册验证码", f"你的验证码是 {code}。")
            final_status = VerificationCodeStatus.ACTIVE
        except Exception as e:
            logger.error(f"发送邮件失败！原因：{e}")
            raise SendEmailError(e)

        finally:
            async with self._session.begin():
                await self._session.execute(
                    update(EmailVerificationCode)
                    .where(
                        EmailVerificationCode.id == record_id,
                        EmailVerificationCode.create_at == create_at,
                        EmailVerificationCode.status == VerificationCodeStatus.SENDING,
                    )
                    .values(status=final_status)
                )

        return retry_after_seconds(create_at, get_settings().cooldown_seconds)
