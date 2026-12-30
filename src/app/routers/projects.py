from fastapi import APIRouter, Form, Query
from fastapi.responses import JSONResponse
from fastapi import HTTPException
from pydantic import ValidationError

from src.app.erros.resource_erros import (
    ResourceNotFoundError,
    ResourceChangedError,
)
from src.app.dependences import UserDep, SessionDep
from src.app.schemas import (
    ListProjectsResponse,
    CreateProjectRequest,
    CreateProjectResponse,
)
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


@router.post("", response_model=CreateProjectResponse, status_code=201)
async def create_project(
    user: UserDep,
    session: SessionDep,
    payload: CreateProjectRequest = Form(media_type="multipart/form-data"),
):
    """创建项目"""

    project_service = ProjectService(session)
    try:
        result = await project_service.create_project(
            owner_id=user.id,
            request=payload,
        )

    except ResourceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    except ResourceChangedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    except ValidationError:
        raise

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail="请检查项目文件及其来源",
        ) from exc

    return CreateProjectResponse(
        status_code=201,
        message="项目创建成功",
        data=result,
    )
