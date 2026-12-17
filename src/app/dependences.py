from fastapi import Depends, Header, HTTPException
from typing import Annotated

from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import status

from src.app.models.users import User
from src.infra.postgresql_db.db import get_async_session
from src.app.services.auth_service import AuthService
from src.app.services.resources_service import ResourcesService
from src.gateways.gateway import GateWay


SessionDep = Annotated[AsyncSession,Depends(get_async_session)]

def get_auth_service(session:SessionDep)->AuthService:
    return AuthService(session)


AuthServiceDep = Annotated[AuthService,Depends(get_auth_service)]



async def get_current_user(
    auth_service: AuthServiceDep,
    authorization: Annotated[str | None, Header()] = None,
) -> User:

    # 1. 提取访问令牌
    scheme, _, token = (authorization or "").partition(" ")

    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="请先登录。",
        )

    # 2. 验证令牌并查询用户
    user = await auth_service.get_current_user(token.strip())

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="登录已失效，请重新登录。",
        )

    return user


UserDep = Annotated[User, Depends(get_current_user)]


def get_resources_service(session: SessionDep) -> ResourcesService:
    return ResourcesService(
        session=session,
        gateway=GateWay()
    )


ResourceServiceDep = Annotated[
    ResourcesService,
    Depends(get_resources_service)
]