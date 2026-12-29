from sqlalchemy import select, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from src.app.task_outputs import OUTPUT_BUILDERS
from src.common.utils.common_utils import get_utcnow
from src.app.models.enums import (
    TaskType,
    TaskSource,
    TaskStatus,
    TASK_TYPE_NAMES,
)
from src.app.models.tasks import Task
from src.app.models.gem_build_tasks import GemBuildTask
from src.app.models.artifacts import Artifact
from src.app.models.files import File
from src.app.schemas import (
    GemBuildTaskPayload,
    TaskDetail,
    TaskArtifact, TaskListData, TaskSummary, QueuedTask,
)
from src.app.task_inputs import INPUT_BUILDERS
from src.executors.schemas import GemBuildInput, ExecutionResult

# 任务类型 -> (Pydantic 参数模型, ORM 业务详情模型)
TASK_MODELS = {
    TaskType.GEM_BUILD: (GemBuildTaskPayload, GemBuildTask),
}


class TaskService:
    """统一任务管理服务"""

    def __init__(self, session: AsyncSession):
        self._session = session

    async def create_task(
        self,
        owner_id: int,
        source: TaskSource,
        task_type: TaskType,
        payload: dict,
        project_id: int | None = None,
    ) -> Task:
        """创建任务"""

        # 1. 获取任务对应的参数模型和业务详情模型
        payload_model, detail_model = TASK_MODELS[task_type]

        # 2. 校验业务参数
        validated_payload = payload_model.model_validate(payload)

        # 3. 开启数据库事务
        async with self._session.begin():

            # 4. 创建任务主表记录
            task = Task(
                owner_id=owner_id,
                project_id=project_id,
                source=source.value,
                task_type=task_type.value,
            )

            self._session.add(task)
            await self._session.flush()

            # 5. 创建业务详情表记录
            detail = detail_model(
                task_id=task.id,
                **validated_payload.model_dump(),
            )

            self._session.add(detail)

        # 6. 返回任务对象
        return task

    async def get_task(
            self,
            owner_id: int,
            task_id: int,
    ) -> TaskDetail | None:
        """查询当前用户的任务详情"""

        async with self._session.begin():

            # 1. 查询任务主表
            stmt = select(Task).where(
                Task.id == task_id,
                Task.owner_id == owner_id,
            ).execution_options(populate_existing=True)

            task = await self._session.scalar(stmt)

            if task is None:
                return None

            # 2. 查询业务详情表
            task_type = TaskType(task.task_type)

            payload_model, detail_model = TASK_MODELS[task_type]

            detail = await self._session.get_one(
                detail_model,
                task.id,
            )

            # 3. 将业务详情转换为字典
            payload = payload_model.model_validate(
                detail,
                from_attributes=True,
            ).model_dump()

            # 4. 查询任务产物
            artifacts = []

            if task.status == TaskStatus.SUCCEEDED:
                stmt = (
                    select(
                        Artifact.file_id,
                        Artifact.role,
                        File.filename,
                    )
                    .join(File, File.id == Artifact.file_id)
                    .where(Artifact.task_id == task.id)
                    .order_by(Artifact.id)
                )

                result = await self._session.execute(stmt)

                artifacts = [
                    TaskArtifact(**row)
                    for row in result.mappings()
                ]

            # 5. 组装并返回任务详情
            return TaskDetail(
                id=task.id,
                project_id=task.project_id,
                source=task.source,
                task_type=task_type,
                title=TASK_TYPE_NAMES[task_type],
                status=task.status,
                created_at=task.created_at,
                started_at=task.started_at,
                finished_at=task.finished_at,
                server_id=task.server_id,
                error_code=task.error_code,
                error_message=task.error_message,
                payload=payload,
                result_data=task.result_data,
                artifacts=artifacts,
            )

    async def list_tasks(
        self,
        owner_id: int,
        project_id: int | None = None,
        page: int = 1,
        page_size: int = 30,
    ) -> TaskListData:
        """分页查询当前用户的全部任务或指定项目下的任务"""

        # 1. 构建查询条件
        conditions = [Task.owner_id == owner_id]

        if project_id is not None:
            conditions.append(Task.project_id == project_id)

        async with self._session.begin():

            # 2. 统计任务总数
            count_stmt = (
                select(func.count())
                .select_from(Task)
                .where(*conditions)
            )

            total = await self._session.scalar(count_stmt) or 0

            # 3. 计算分页偏移量
            offset = (page - 1) * page_size

            # 4. 查询当前页的任务基本信息
            stmt = (
                select(
                    Task.id,
                    Task.project_id,
                    Task.source,
                    Task.task_type,
                    Task.status,
                    Task.created_at,
                    Task.started_at,
                    Task.finished_at,
                )
                .where(*conditions)
                .order_by(
                    Task.created_at.desc(),
                    Task.id.desc(),
                )
                .offset(offset)
                .limit(page_size)
            )

            result = await self._session.execute(stmt)

            # 5. 组装任务列表
            items = [
                TaskSummary(
                    title=TASK_TYPE_NAMES[TaskType(row["task_type"])],
                    **row,
                )
                for row in result.mappings()
            ]

        # 6. 返回分页结果
        return TaskListData(
            items=items,
            total=total,
            page=page,
            page_size=page_size,
        )

    async def cancel_task(
        self,
        owner_id: int,
        task_id: int,
    ) -> TaskStatus | None:
        """逻辑取消当前用户的任务，返回操作后的状态"""

        async with self._session.begin():

            # 1. 查询任务并获取行级锁
            stmt = (
                select(Task)
                .where(
                    Task.id == task_id,
                    Task.owner_id == owner_id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            )

            task = await self._session.scalar(stmt)

            # 2. 判断任务是否存在
            if task is None:
                return None

            # 3. 判断当前任务状态是否允许取消
            status = TaskStatus(task.status)

            if status not in (TaskStatus.QUEUED, TaskStatus.RUNNING):
                return status

            # 4. 更新任务状态和结束时间
            task.status = TaskStatus.CANCELLED.value
            task.finished_at = get_utcnow()

        # 5. 返回取消后的状态
        return TaskStatus.CANCELLED

    async def get_queued_tasks(
        self,
        limit: int = 100,
    ) -> list[QueuedTask]:
        """查询等待调度的任务"""

        # 1. 构建查询语句
        stmt = (
            select(
                Task.id.label("task_id"),
                Task.task_type,
            )
            .where(Task.status == TaskStatus.QUEUED)
            .order_by(
                Task.created_at.asc(),
                Task.id.asc(),
            )
            .limit(limit)
        )

        # 2. 执行查询
        async with self._session.begin():

            result = await self._session.execute(stmt)

            # 3. 组装返回结果
            return [
                QueuedTask(**row)
                for row in result.mappings()
            ]

    async def mark_running(
        self,
        task_id: int,
        server_id: str,
    ) -> bool:
        """将排队中的任务标记为运行状态，并记录执行实例"""

        # 1. 构建原子更新语句
        stmt = (
            update(Task)
            .where(
                Task.id == task_id,
                Task.status == TaskStatus.QUEUED,
            )
            .values(
                status=TaskStatus.RUNNING.value,
                server_id=server_id,
                started_at=func.now(),
            )
            .returning(Task.id)
        )

        # 2. 开启事务并执行更新
        async with self._session.begin():
            updated_id = await self._session.scalar(stmt)

        # 3. 判断是否分配成功
        return updated_id is not None

    async def _get_file_keys(
        self,
        file_ids: list[int],
    ) -> dict[int, str]:
        """批量查询文件 ID 对应的 MinIO 对象存储路径"""

        if not file_ids:
            return {}

        # 1. 构建查询语句
        stmt = select(
            File.id,
            File.object_key,
        ).where(
            File.id.in_(file_ids)
        )

        # 2. 执行查询
        result = await self._session.execute(stmt)

        # 3. 将查询结果转换为字典
        file_keys = {
            file_id: object_key
            for file_id, object_key in result
            if object_key
        }

        # 4. 检查是否存在缺失的文件或存储路径
        missing_ids = set(file_ids) - file_keys.keys()

        if missing_ids:
            raise ValueError(
                f"文件 {sorted(missing_ids)} 不存在或未设置 object_key"
            )

        return file_keys


    async def get_execution_input(
        self,
        task_id: int,
    ) -> GemBuildInput | None:
        """为运行中的任务组装执行器输入参数"""

        async with self._session.begin():

            # 1. 查询运行中任务的任务类型
            stmt = select(Task.task_type).where(
                Task.id == task_id,
                Task.status == TaskStatus.RUNNING,
            )

            task_type_value = await self._session.scalar(stmt)

            if task_type_value is None:
                return None

            # 2. 获取对应的业务详情 ORM 模型
            task_type = TaskType(task_type_value)

            _, detail_model = TASK_MODELS[task_type]

            # 3. 查询业务详情表
            detail = await self._session.get_one(
                detail_model,
                task_id,
            )

            # 4. 获取对应的执行参数组装函数
            builder = INPUT_BUILDERS[task_type]

            # 5. 组装并返回执行参数
            return await builder(
                detail,
                self._get_file_keys,
            )

    async def complete_task(
        self,
        task_id: int,
        result: ExecutionResult,
    ) -> bool:
        """登记任务产物和个人资料，将运行中的任务标记为成功"""

        async with self._session.begin():

            # 1. 查询并锁定仍在运行的任务
            stmt = (
                select(Task)
                .where(
                    Task.id == task_id,
                    Task.status == TaskStatus.RUNNING,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            )

            task = await self._session.scalar(stmt)

            if task is None:
                return False

            # 2. 组装文件记录
            files = [
                File(
                    filename=output.filename,
                    sha256=output.sha256,
                    size_bytes=output.size_bytes,
                    content_type=output.content_type,
                    storage_type="minio",
                    object_key=output.object_key,
                )
                for output in result.artifacts
            ]

            # 3. 批量登记文件并获取文件 ID
            self._session.add_all(files)
            await self._session.flush()

            # 4. 组装任务产物关联记录
            artifacts = [
                Artifact(
                    task_id=task.id,
                    file_id=file_record.id,
                    role=output.role,
                )
                for output, file_record in zip(
                    result.artifacts, files, strict=True
                )
            ]

            self._session.add_all(artifacts)

            # 5. 获取对应业务的输出组装函数
            task_type = TaskType(task.task_type)
            builder = OUTPUT_BUILDERS.get(task_type)

            # 6. 根据业务规则登记个人资料
            if builder is not None:

                _, detail_model = TASK_MODELS[task_type]

                detail = await self._session.get_one(
                    detail_model,
                    task.id,
                )

                resources = builder(
                    owner_id=task.owner_id,
                    detail=detail,
                    artifacts=artifacts,
                )

                self._session.add_all(resources)

            # 7. 更新任务执行结果和状态
            task.result_data = result.data
            task.status = TaskStatus.SUCCEEDED.value
            task.finished_at = get_utcnow()

        # 8. 事务提交成功
        return True

    async def fail_task(
        self,
        task_id: int,
        error_code: str,
        error_message: str,
    ) -> bool:
        """将运行中的任务标记为失败，并记录失败原因"""

        # 1. 构建原子更新语句
        stmt = (
            update(Task)
            .where(
                Task.id == task_id,
                Task.status == TaskStatus.RUNNING,
            )
            .values(
                status=TaskStatus.FAILED.value,
                error_code=error_code,
                error_message=error_message,
                finished_at=func.now(),
            )
            .returning(Task.id)
        )

        # 2. 开启事务并执行更新
        async with self._session.begin():
            updated_id = await self._session.scalar(stmt)

        # 3. 判断是否更新成功
        return updated_id is not None

    async def recover_interrupted_tasks(
            self,
            running_task_ids: set[int],
    ) -> int:
        """将未被调度器跟踪的运行中任务标记为失败，返回更新数量。"""

        # 1. 只更新仍在运行、且不在跟踪集合中的任务
        stmt = (
            update(Task)
            .where(
                Task.status == TaskStatus.RUNNING,
                Task.id.not_in(running_task_ids),
            )
            .values(
                status=TaskStatus.FAILED.value,
                error_code="TASK_INTERRUPTED",
                error_message="任务执行中断，无法确认执行结果。",
                finished_at=func.now(),
            )
            .returning(Task.id)
        )

        # 2. 执行更新，取出本次实际更新的任务 ID
        async with self._session.begin():
            result = await self._session.scalars(stmt)

            recovered_ids = result.all()

        # 3. 事务提交成功后返回更新数量
        return len(recovered_ids)