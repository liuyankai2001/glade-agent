import jwt
from asyncio import to_thread
from datetime import timedelta
from dataclasses import dataclass
from hashlib import sha256
from secrets import token_urlsafe
from pwdlib import PasswordHash
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlalchemy import select, update,or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession


from src.common.utils.token_utils import hash_refresh_token, create_access_token
from src.app.models.auth_sessions import AuthSession


from src.app.erros.register_erros import UsernameAlreadyExistsError, EmailAlreadyExistsError, \
    InvalidRegistrationCodeError
from src.app.models.users import User
from src.infra.postgresql_db.db import logger
from src.app.erros.send_email_erros import EmailCodeCooldownError, SendEmailError
from src.app.models.enums import VerificationCodePurpose, VerificationCodeStatus
from src.app.models.verification_codes import EmailVerificationCode
from src.common.config.settings import get_settings
from src.common.utils.common_utils import get_utcnow
from src.common.utils.verification_code_utils import generate_code, retry_after_seconds, is_expired
from src.infra.mails.smtp import send_email

password_hasher = PasswordHash.recommended()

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


    async def register(self,username:str,email:str,email_code:str,password:str):
        email = email.strip()
        async with self._session.begin():
            # 1.判断用户名是否已存在
            stmt = select(User).where(User.username==username)
            is_exist = await self._session.scalar(stmt)
            if is_exist:
                raise UsernameAlreadyExistsError()

            # 2.判断验证码是否有效并且正确
            stmt = (
                select(EmailVerificationCode)
                .where(
                    EmailVerificationCode.email == email,
                    EmailVerificationCode.purpose == VerificationCodePurpose.REGISTER,
                )
                .with_for_update()
            )
            code_record = await self._session.scalar(stmt)

            if (
                    code_record is None
                    or code_record.status != VerificationCodeStatus.ACTIVE
                    or is_expired(code_record.create_at, get_settings().verification_code_expired)
                    or code_record.code != email_code
            ):
                raise InvalidRegistrationCodeError()

            # 3.判断邮箱是否已被注册
            stmt = select(User.id).where(User.email == email)
            existing_email_user_id = await self._session.scalar(stmt)

            if existing_email_user_id is not None:
                raise EmailAlreadyExistsError()


            # 4.创建用户
            hashed_password = await to_thread(password_hasher.hash, password)
            user = User(username=username,email=email,password=hashed_password)
            self._session.add(user)

            try:
                await self._session.flush()
            except IntegrityError as exc:
                if isinstance(exc.orig, UniqueViolation):
                    constraint = exc.orig.diag.constraint_name
                    if constraint == "users_username_key":
                        raise UsernameAlreadyExistsError() from exc
                    if constraint == "users_email_key":
                        raise EmailAlreadyExistsError() from exc
                raise

            # 5.将验证码标记为 used，并关联新用户
            code_record.status = VerificationCodeStatus.USED
            code_record.user_id = user.id

            # 6. 为新用户创建登录会话
            settings = get_settings()
            now = get_utcnow()

            refresh_token = token_urlsafe(32)
            refresh_token_hash = hash_refresh_token(refresh_token)
            self._session.add(
                AuthSession(
                    user_id=user.id,
                    refresh_token_hash=refresh_token_hash,
                    expires_at=now + timedelta(days=settings.refresh_token_ttl_days),
                )
            )
            access_token = create_access_token(user_id=user.id,expires_at=now + timedelta(minutes=settings.access_token_ttl_minutes),)


            # 7. 事务提交后，返回 access_token 和 refresh_token

        return access_token,refresh_token

    async def refresh(self,refresh_token:str):

        # 1. 计算浏览器传来的刷新令牌的摘要
        refresh_token_hash = hash_refresh_token(refresh_token)

        # 2.查询会话是否过期
        stmt = select(AuthSession).where(AuthSession.refresh_token_hash == refresh_token_hash)
        auth_session = await self._session.scalar(stmt)
        if auth_session is None:
            return None

        now = get_utcnow()
        if auth_session.expires_at <= now:
            return None

        user:User = await self._session.get(User, auth_session.user_id)
        if user is None or not user.is_active:
            return None

        # 3.签发新令牌
        # 签发新的访问令牌并返回
        expires_at = now + timedelta(
            minutes=get_settings().access_token_ttl_minutes
        )

        return create_access_token(
            user_id=user.id,
            expires_at=expires_at,
        )