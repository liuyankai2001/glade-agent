from fastapi import Depends
from typing import Annotated

from sqlalchemy.ext.asyncio import AsyncSession

from src.infra.postgresql_db.db import get_async_session
from src.app.services.auth_service import AuthService


SessionDep = Annotated[AsyncSession,Depends(get_async_session)]

def get_auth_service(session:SessionDep)->AuthService:
    return AuthService(session)


AuthServiceDep = Annotated[AuthService,Depends(get_auth_service)]