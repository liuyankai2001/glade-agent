import jwt
from asyncio import to_thread
from datetime import timedelta
from dataclasses import dataclass
from hashlib import sha256
from secrets import token_urlsafe
from pwdlib import PasswordHash
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlalchemy import select, update, or_, delete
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
dummy_password_hash = password_hasher.hash(token_urlsafe(32))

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
            if not saved:   # 已存在记录，但仍在冷却期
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

            refresh_token = token_urlsafe(32) # 返回一个长度为43的随机字符串
            refresh_token_hash = hash_refresh_token(refresh_token) # 将这个字符串进行hash到64位，存储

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

        user:User|None = await self._session.get(User, auth_session.user_id)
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

    async def login(self,username:str,password:str,remember_me):
        # 1.根据用户名查询用户
        async with self._session.begin():
            stmt = select(User).where(User.username == username)
            user = await self._session.scalar(stmt)
            # 2.验证密码是否正确
            password_hash = user.password if user else dummy_password_hash
            valid = await to_thread(
                password_hasher.verify,
                password,
                password_hash,
            )

            # 3.判断账号是否被停用
            if user is None or not valid or not user.is_active:
                return None
            # 4.根据 remember_me 创建登录会话
            tokens = self._create_login_session(user.id, remember_me)

        # 5.事务提交后返回两个令牌
        return tokens

    def _create_login_session(self, user_id:int, remember_me:bool):
        settings = get_settings()
        now = get_utcnow()
        # 1. 确定刷新会话的有效期
        if remember_me:
            lifetime = timedelta(days=settings.refresh_token_ttl_days)
        else:
            lifetime = timedelta(hours=settings.normal_session_ttl_hours)

        # 2. 生成刷新令牌
        refresh_token = token_urlsafe(32)

        # 3. 保存登录会话
        self._session.add(
            AuthSession(
                user_id=user_id,
                refresh_token_hash=hash_refresh_token(refresh_token),
                expires_at=now + lifetime,
            )
        )

        # 4. 生成访问令牌
        access_token = create_access_token(
            user_id=user_id,
            expires_at=now + timedelta(
                minutes=settings.access_token_ttl_minutes
            ),
        )
        return access_token, refresh_token

    async def get_current_user(self, access_token: str) -> User|None:
        settings = get_settings()
        try:
            payload = jwt.decode(
                access_token,
                settings.jwt_secret,
                algorithms=[settings.jwt_algorithm],
                options={"require": ["sub", "exp"]},
            )

            # 2. 获取用户 ID
            user_id = int(payload["sub"])
        except (jwt.InvalidTokenError, ValueError, TypeError, OverflowError):
            return None

        if not 0 < user_id <= 2 ** 63 - 1:
            return None

        # 3. 查询用户
        async with self._session.begin():
            user = await self._session.get(User, user_id)

        # 4. 判断用户是否存在、是否被停用
        if user is None or not user.is_active:
            return None

        return user # type: ignore

    async def logout(self, refresh_token: str) -> None:

        # 1. 计算刷新令牌的摘要
        refresh_token_hash = hash_refresh_token(refresh_token)

        # 2. 构建删除语句
        stmt = delete(AuthSession).where(
            AuthSession.refresh_token_hash == refresh_token_hash
        )

        # 3. 开启事务，执行删除
        async with self._session.begin():
            await self._session.execute(stmt)