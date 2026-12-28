import asyncio

from src.app.services.task_service import TaskService
from src.common.runtime.logger import logger
from src.infra.postgresql_db.db import async_session_factory
from src.scheduler.settings import get_scheduler_settings


class TaskScheduler:
    """统一任务调度器"""

    def __init__(
        self,
        settings=get_scheduler_settings(),
    ):
        # 调度轮询间隔，单位为秒
        self._poll_interval = settings.poll_interval_second

    async def run(self) -> None:
        """持续运行任务调度器"""

        logger.info("调度器已启动，轮询间隔为 %s 秒", self._poll_interval)

        while True:

            # 1. 执行一轮任务调度
            await self.schedule_once()

            # 2. 等待下一轮调度
            await asyncio.sleep(self._poll_interval)

    async def schedule_once(self) -> None:
        """执行一轮任务调度"""

        # 1. 查询等待调度的任务
        async with async_session_factory() as session:
            task_service = TaskService(session)
            queued_tasks = await task_service.get_queued_tasks()

        # 2. 没有排队任务，结束本轮调度
        if not queued_tasks:
            logger.debug("当前没有排队任务")
            return

        logger.info("本轮读取到 %s 个排队任务", len(queued_tasks))

        # 3. 获取空闲服务器实例（待实现）

        # 4. 匹配任务与服务器实例（待实现）

        # 5. 异步分配任务（待实现）