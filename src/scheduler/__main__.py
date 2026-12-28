from src.common.runtime.event_loop import run_async
from src.infra.postgresql_db.db import async_engine
from src.scheduler.task_scheduler import TaskScheduler


async def main() -> None:
    """任务调度器启动入口"""

    # 1. 创建任务调度器
    scheduler = TaskScheduler()

    try:
        # 2. 启动任务调度器
        await scheduler.run()

    finally:
        # 3. 调度器退出时释放数据库连接池
        await async_engine.dispose()


if __name__ == "__main__":
    run_async(main())