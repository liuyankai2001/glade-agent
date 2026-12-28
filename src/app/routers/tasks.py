from fastapi import Path, Query

from src.app.schemas import TaskSummary
from src.app.services.task_service import TaskService

from fastapi import APIRouter, File, Form, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, ValidationError

from src.app.dependences import UserDep, SessionDep, MinioGatewayDep
from src.app.models.enums import TaskSource, TaskStatus, TaskType
from src.app.task_submissions import SubmissionError, submit_task


router = APIRouter(prefix="/api/tasks", tags=["tasks"])


class CreateTaskRequest(BaseModel):
    """创建任务请求参数"""

    model_config = ConfigDict(extra="forbid")

    task_type: TaskType
    project_id: str | None = None
    inputs: dict


def _error(status_code: int, code: str, message: str):
    """返回任务接口错误响应"""

    return JSONResponse(
        status_code=status_code,
        content={
            "status_code": status_code,
            "code": code,
            "message": message,
        },
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_task(
    user: UserDep,
    session: SessionDep,
    minio_gateway: MinioGatewayDep,
    payload: str = Form(...),
    files: list[UploadFile] | None = File(None),
):
    """创建任务"""

    # 1. 解析任务请求参数
    try:
        request = CreateTaskRequest.model_validate_json(payload)

    except ValidationError:
        return _error(
            422,
            "INVALID_INPUT",
            "请检查任务类型和输入参数。",
        )

    # 2. 调用任务提交业务逻辑
    try:
        task_id = await submit_task(
            session=session,
            minio_gateway=minio_gateway,
            owner_id=user.id,
            source=TaskSource.MANUAL,
            task_type=request.task_type,
            project_id=request.project_id,
            inputs=request.inputs,
            files=files or [],
        )

    except SubmissionError as exc:
        return _error(
            exc.status_code,
            exc.code,
            exc.message,
        )

    # 3. 返回任务创建结果
    return {
        "status_code": 201,
        "message": "任务创建成功",
        "data": {
            "id": str(task_id),
            "status": TaskStatus.QUEUED.value,
        },
    }

def _task_summary(task: TaskSummary) -> dict:
    """转换前端需要的任务摘要"""

    data = task.model_dump(
        mode="json",
        include=set(TaskSummary.model_fields),
    )

    # 将数据库 ID 转换成前端使用的字符串
    data["id"] = str(task.id)

    if task.project_id is not None:
        data["project_id"] = str(task.project_id)

    return data

@router.get("")
async def list_tasks(
    user: UserDep,
    session: SessionDep,
    page: int = Query(1, ge=1, le=2_147_483_647),
    page_size: int = Query(30, ge=1, le=100),
):
    """查询当前用户的全部任务"""

    # 1. 创建任务管理服务
    task_service = TaskService(session)

    # 2. 查询当前用户的任务列表
    result = await task_service.list_tasks(
        owner_id=user.id,
        page=page,
        page_size=page_size,
    )

    # 3. 获取分页信息
    data = result.model_dump(
        exclude={"items"}
    )

    # 4. 组装任务摘要
    data["items"] = [
        _task_summary(item)
        for item in result.items
    ]

    # 5. 返回查询结果
    return {
        "status_code": 200,
        "message": "查询成功",
        "data": data,
    }


@router.get("/{task_id}")
async def get_task(
    user: UserDep,
    session: SessionDep,
    task_id: int = Path(
        ...,
        gt=0,
        le=9_223_372_036_854_775_807,
    ),
):
    """查询指定任务的详细信息"""

    # 1. 创建任务管理服务
    task_service = TaskService(session)

    # 2. 查询任务详情
    task = await task_service.get_task(
        owner_id=user.id,
        task_id=task_id,
    )

    # 3. 判断任务是否存在
    if task is None:
        return _error(
            404,
            "NOT_FOUND",
            "任务不存在或无权查看。",
        )

    # 4. 获取任务基本信息
    data = _task_summary(task)

    # 5. 补充任务详情
    data["model_name"] = task.payload.get("model_name")

    data["error_message"] = task.error_message

    data["artifacts"] = [
        {"filename": item.filename}
        for item in task.artifacts
    ]

    # 6. 返回查询结果
    return {
        "status_code": 200,
        "message": "查询成功",
        "data": data,
    }


@router.post("/{task_id}/cancel")
async def cancel_task(
    user: UserDep,
    session: SessionDep,
    task_id: int = Path(
        ...,
        gt=0,
        le=9_223_372_036_854_775_807,
    ),
):
    """逻辑取消当前用户的任务"""

    # 1. 创建任务管理服务
    task_service = TaskService(session)

    # 2. 调用取消任务方法
    current_status = await task_service.cancel_task(
        owner_id=user.id,
        task_id=task_id,
    )

    # 3. 判断任务是否存在
    if current_status is None:
        return _error(
            404,
            "NOT_FOUND",
            "任务不存在或无权操作。",
        )

    # 4. 根据实际状态生成提示信息
    if current_status == TaskStatus.CANCELLED:
        message = "任务已取消"
    else:
        message = "任务已结束，状态未改变"

    # 5. 返回任务实际状态
    return {
        "status_code": 200,
        "message": message,
        "data": {
            "id": str(task_id),
            "status": current_status.value,
        },
    }