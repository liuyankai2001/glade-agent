from fastapi import Depends, Header, HTTPException
from typing import Annotated

from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import status
import httpx
from fastapi import Request
from src.app.models.users import User
from src.infra.postgresql_db.db import get_async_session
from src.app.services.auth_service import AuthService
from src.app.services.resources_service import ResourcesService
from src.gateways.bactabolize_gateway import BactabolizeGateway
from src.gateways.minio_gateway import MinioGateway


SessionDep = Annotated[AsyncSession,Depends(get_async_session)]
MinioGatewayDep = Annotated[MinioGateway, Depends(MinioGateway)]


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


def get_resources_service(
    session: SessionDep,
    minio_gateway: MinioGatewayDep,
) -> ResourcesService:
    return ResourcesService(
        session=session,
        minio_gateway=minio_gateway,
    )


ResourceServiceDep = Annotated[
    ResourcesService,
    Depends(get_resources_service)
]

async def get_http_client(request: Request) -> httpx.AsyncClient:
    """获取应用启动时创建的 HTTP 客户端"""
    return request.app.state.http_client


HttpClientDep = Annotated[
    httpx.AsyncClient,
    Depends(get_http_client)
]

def get_bactabolize_gateway(client: HttpClientDep) -> BactabolizeGateway:
    return BactabolizeGateway(client=client)


BactabolizeGatewayDep = Annotated[
    BactabolizeGateway,
    Depends(get_bactabolize_gateway)
]
