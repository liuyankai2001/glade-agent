from fastapi import APIRouter, Form, HTTPException, Path, Query, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from src.app.erros.resource_erros import (
    ResourceNotFoundError,
    ResourceChangedError,
)
from src.app.dependences import UserDep, SessionDep
from src.app.schemas import (
    ChangeProjectFileRequest,
    ListProjectsResponse,
    CreateProjectRequest,
    CreateProjectResponse,
    ProjectFileSlot,
    RenameProjectRequest,
)
from src.app.services.project_service import (
    InvalidProjectCursor,
    ProjectService,
)


router = APIRouter(
    prefix="/api/projects",
    tags=["projects"],
)


def _project_not_found() -> JSONResponse:
    return JSONResponse(
        status_code=404,
        content={
            "status_code": 404,
            "code": "NOT_FOUND",
            "message": "项目不存在或无权访问",
        },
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


@router.get("/{project_id}")
async def get_project(
    user: UserDep,
    session: SessionDep,
    project_id: int = Path(gt=0, le=2**63 - 1),
):
    """获取当前用户的项目详情"""

    project_service = ProjectService(session)
    project = await project_service.get_project(
        owner_id=user.id,
        project_id=project_id,
    )

    if project is None:
        return _project_not_found()

    return {
        "status_code": 200,
        "message": "查询成功",
        "data": project,
    }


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


@router.patch("/{project_id}")
async def rename_project(
    payload: RenameProjectRequest,
    user: UserDep,
    session: SessionDep,
    project_id: int = Path(gt=0, le=2**63 - 1),
):
    """修改当前用户的项目名称"""

    project_service = ProjectService(session)
    project = await project_service.rename_project(
        owner_id=user.id,
        project_id=project_id,
        name=payload.name,
    )

    if project is None:
        return _project_not_found()

    return {
        "status_code": 200,
        "message": "项目名称修改成功",
        "data": project,
    }


@router.put("/{project_id}/files/{slot}")
async def change_project_file(
    user: UserDep,
    session: SessionDep,
    slot: ProjectFileSlot,
    project_id: int = Path(gt=0, le=2**63 - 1),
    payload: ChangeProjectFileRequest = Form(media_type="multipart/form-data"),
):
    """更换当前项目的 GEM 模型或培养基"""

    project_service = ProjectService(session)
    try:
        project = await project_service.change_project_file(
            owner_id=user.id,
            project_id=project_id,
            slot=slot,
            request=payload,
        )
    except ResourceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ResourceChangedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValidationError:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="请检查项目文件及其来源") from exc

    if project is None:
        return _project_not_found()

    return {
        "status_code": 200,
        "message": "项目资料更换成功",
        "data": project,
    }


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    user: UserDep,
    session: SessionDep,
    project_id: int = Path(gt=0, le=2**63 - 1),
):
    """删除当前用户的项目。"""

    project_service = ProjectService(session)
    deleted = await project_service.delete_project(
        owner_id=user.id,
        project_id=project_id,
    )

    if not deleted:
        return _project_not_found()

    return Response(status_code=204)
