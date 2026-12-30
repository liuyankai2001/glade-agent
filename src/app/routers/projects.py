from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from src.app.dependences import UserDep, SessionDep
from src.app.schemas import ListProjectsResponse
from src.app.services.project_service import (
    InvalidProjectCursor,
    ProjectService,
)


router = APIRouter(
    prefix="/api/projects",
    tags=["projects"],
)


@router.get("", response_model=ListProjectsResponse)
async def list_projects(
    user: UserDep,
    session: SessionDep,
    cursor: str | None = None,
    limit: int = Query(30, ge=1, le=100),
):
    """获取当前用户的项目列表"""

    # 1. 创建项目管理服务
    project_service = ProjectService(session)

    # 2. 查询当前用户的项目列表
    try:
        result = await project_service.list_projects(
            owner_id=user.id,
            cursor=cursor,
            limit=limit,
        )

    except InvalidProjectCursor as exc:
        return JSONResponse(
            status_code=422,
            content={
                "status_code": 422,
                "code": "INVALID_INPUT",
                "message": str(exc),
                "field": "cursor",
            },
        )

    # 3. 返回项目列表
    return ListProjectsResponse(
        status_code=200,
        message="查询成功",
        data=result,
    )