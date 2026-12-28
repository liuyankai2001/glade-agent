from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from src.app.models.enums import TaskType, TaskSource
from src.app.services.task_service import TaskService
from src.gateways.minio_gateway import MinioGateway

from .SubmissionError import SubmissionError
from .gem_build import prepare_gem_build


# 任务类型 -> 任务提交参数处理函数
SUBMISSION_HANDLERS = {
    TaskType.GEM_BUILD: prepare_gem_build,
}


async def submit_task(
    session: AsyncSession,
    minio_gateway: MinioGateway,
    owner_id: int,
    source: TaskSource,
    task_type: TaskType,
    project_id: str | None,
    inputs: dict,
    files: list[UploadFile],
) -> int:
    """统一提交任务"""

    # 1. 当前项目尚未接入数据库
    if project_id is not None:
        raise SubmissionError(
            422,
            "INVALID_INPUT",
            "当前暂不支持关联项目。",
        )

    # 2. 根据任务类型获取业务处理函数
    handler = SUBMISSION_HANDLERS[task_type]

    # 3. 处理输入文件，组装任务参数
    payload = await handler(
        session=session,
        minio_gateway=minio_gateway,
        owner_id=owner_id,
        inputs=inputs,
        files=files,
    )

    # 4. 创建任务
    task_service = TaskService(session)

    task = await task_service.create_task(
        owner_id=owner_id,
        source=source,
        task_type=task_type,
        project_id=project_id,
        payload=payload,
    )

    # 5. 返回任务 ID
    return task.id