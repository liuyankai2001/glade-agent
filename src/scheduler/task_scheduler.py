import asyncio
from src.app.schemas import QueuedTask
from src.app.services.task_service import TaskService
from src.common.runtime.logger import logger
from src.infra.postgresql_db.db import async_session_factory
from src.scheduler.settings import get_scheduler_settings
from src.app.models.enums import TaskType


class TaskScheduler:
    """统一任务调度器"""

    def __init__(
            self,
            registry: dict[TaskType, dict],
            settings=get_scheduler_settings(),
    ):
        # 1. 业务注册表
        self._registry = registry

        # 2. 调度轮询间隔
        self._poll_interval = settings.poll_interval_second

        # 3. 正在执行的后台任务
        # server_id -> {"task_id": int, "job": asyncio.Task}
        self._running_tasks: dict[str, dict] = {}

    async def run(self) -> None:
        """持续运行任务调度器"""

        logger.info(
            "调度器已启动，轮询间隔为 %s 秒",
            self._poll_interval,
        )

        while True:

            try:
                # 1. 执行一轮任务调度
                await self.schedule_once()

            except Exception:
                # 2. 记录本轮调度异常
                logger.exception(
                    "本轮调度失败，%s 秒后继续下一轮",
                    self._poll_interval,
                )

            # 3. 等待下一轮调度
            await asyncio.sleep(self._poll_interval)

    async def schedule_once(self) -> None:
        """执行一轮任务调度"""
        self._cleanup_finished_tasks()

        # 2. 获取正在跟踪的任务 ID
        running_task_ids = set()

        for entry in self._running_tasks.values():
            running_task_ids.add(entry["task_id"])

        async with async_session_factory() as session:

            task_service = TaskService(session)

            # 3. 修复失去跟踪的运行中任务
            recovered_count = await task_service.recover_interrupted_tasks(
                running_task_ids=running_task_ids,
            )

            if recovered_count > 0:
                logger.warning(
                    "已将 %s 条失去跟踪的任务标记为失败",
                    recovered_count,
                )

            # 4. 查询等待调度的任务
            queued_tasks = await task_service.get_queued_tasks()

        # 2. 没有排队任务，结束本轮调度
        if not queued_tasks:
            logger.debug("当前没有排队任务")
            return

        logger.info("本轮读取到 %s 个排队任务", len(queued_tasks))

        # 3. 按照任务类型分组
        groups = {}

        for task in queued_tasks:
            groups.setdefault(task.task_type, []).append(task)

        # 4. 获取每种业务的空闲实例
        for task_type, tasks in groups.items():
            idle_servers = await self.get_idle_servers(task_type)

            logger.info(
                "%s 排队 %s 条，空闲实例 %s",
                task_type.value,
                len(tasks),
                idle_servers,
            )

            # 5. 匹配任务与服务器实例
            for task, server_id in zip(tasks, idle_servers):
                # 6. 异步分配任务
                job = asyncio.create_task(
                    self.assign_task(task, server_id)
                )

                # 7. 登记实例占用及后台任务信息
                self._running_tasks[server_id] = {
                    "task_id": task.task_id,
                    "job": job,
                }

    async def get_idle_servers(
            self,
            task_type: TaskType,
    ) -> list[str]:
        """获取指定任务类型的空闲实例"""

        # 1. 获取对应的业务配置
        config = self._registry.get(task_type)

        if config is None:
            logger.warning("任务类型 %s 尚未注册", task_type.value)
            return []

        # 2. 获取对应的 Gateway
        gateway = config["gateway"]

        # 3. 排除调度器已经占用的实例
        server_ids = []

        for server_id in config["servers"]:
            if server_id not in self._running_tasks:
                server_ids.append(server_id)

        # 4. 并发查询实例状态
        checks = [
            gateway.health(server_id)
            for server_id in server_ids
        ]

        statuses = await asyncio.gather(
            *checks,
            return_exceptions=True,
        )

        # 5. 筛选空闲实例
        idle_servers = []

        for server_id, status in zip(server_ids, statuses):

            if status == "idle":
                idle_servers.append(server_id)

            elif isinstance(status, Exception):
                logger.warning(
                    "实例 %s 健康检查失败，%s",
                    server_id,
                    status,
                )

        # 6. 返回空闲实例列表
        return idle_servers

    async def assign_task(
            self,
            task: QueuedTask,
            server_id: str,
    ) -> None:
        """后台执行单个任务并登记执行结果"""

        # 1. 获取对应业务的执行器
        executor = self._registry[task.task_type]["executor"]

        # 2. 创建独立的数据库会话
        async with async_session_factory() as session:
            # 3. 创建任务管理服务
            task_service = TaskService(session)

            # 4. 将任务标记为运行中
            started = await task_service.mark_running(
                task_id=task.task_id,
                server_id=server_id,
            )

            # 5. 分配失败，结束当前后台任务
            if not started:
                return

        # 6. 准备执行参数
        error_code = "INPUT_PREPARATION_FAILED"
        error_message = "任务输入准备失败。"

        try:
            async with async_session_factory() as session:
                task_service = TaskService(session)

                payload = await task_service.get_execution_input(
                    task_id=task.task_id,
                )

            # 7. 任务已不处于运行状态
            if payload is None:
                return

            # 8. 调用执行器执行任务
            error_code = "EXECUTION_FAILED"
            error_message = "任务执行失败。"

            result = await executor.execute(
                task_id=task.task_id,
                payload=payload,
                server_id=server_id,
            )

            # 9. 登记执行结果
            error_code = "RESULT_SAVE_FAILED"
            error_message = "任务已执行，但结果登记失败。"

            async with async_session_factory() as session:
                task_service = TaskService(session)

                await task_service.complete_task(
                    task_id=task.task_id,
                    result=result,
                )

        except Exception as exc:

            # 10. 记录异常日志
            logger.exception(
                "任务 %s 处理异常，实例 %s",
                task.task_id,
                server_id,
            )

            # 11. 保留已有的业务错误码
            error_code = getattr(exc, "error_code", error_code)

            if error_code in {
                "RESULT_UNKNOWN",
                "INCOMPLETE_DOWNLOAD",
                "INVALID_RESPONSE",
            }:
                error_message = "无法确认执行结果，请先核实再重新提交。"

            # 12. 登记任务失败信息
            async with async_session_factory() as session:
                task_service = TaskService(session)

                await task_service.fail_task(
                    task_id=task.task_id,
                    error_code=error_code,
                    error_message=error_message,
                )

    def _cleanup_finished_tasks(self) -> None:
        """收集已结束的后台任务异常，清理本地占用记录"""

        # 1. 遍历正在跟踪的后台任务
        for server_id, entry in list(self._running_tasks.items()):

            # 2. 获取任务 ID 和后台任务对象
            task_id = entry["task_id"]
            job = entry["job"]

            # 3. 跳过尚未结束的任务
            if not job.done():
                continue

            try:
                # 4. 获取后台任务的执行结果
                job.result()

            except asyncio.CancelledError:
                # 5. 后台协程被取消
                logger.info(
                    "任务 %s 的后台协程已取消，实例 %s",
                    task_id,
                    server_id,
                )

            except Exception:
                # 6. 收集未处理的异常
                logger.exception(
                    "任务 %s 的后台协程异常退出，实例 %s",
                    task_id,
                    server_id,
                )

            finally:
                # 7. 清理实例占用记录
                if self._running_tasks.get(server_id) is entry:
                    del self._running_tasks[server_id]