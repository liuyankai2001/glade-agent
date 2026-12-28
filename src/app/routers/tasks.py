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