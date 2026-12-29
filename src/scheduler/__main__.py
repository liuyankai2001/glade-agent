from src.common.runtime.event_loop import run_async
from src.common.config.settings import get_settings

from src.infra.postgresql_db.db import async_engine
from src.infra.http.http_client import create_http_client

from src.app.models.enums import TaskType

from src.gateways.minio_gateway import MinioGateway
from src.gateways.bactabolize_gateway import BactabolizeGateway

from src.executors.gem_build_executor import GemBuildExecutor

from src.scheduler.task_scheduler import TaskScheduler


async def main() -> None:
    """任务调度器启动入口"""

    # 1. 加载系统配置
    settings = get_settings()

    try:
        # 2. 创建 HTTP 客户端
        async with create_http_client() as client:

            # 3. 初始化 Gateway
            minio_gateway = MinioGateway()

            bactabolize_gateway = BactabolizeGateway(client)

            # 4. 初始化 Executor
            gem_build_executor = GemBuildExecutor(
                minio_gateway=minio_gateway,
                bactabolize_gateway=bactabolize_gateway,
            )

            # 5. 注册业务
            registry = {
                TaskType.GEM_BUILD: {
                    "servers": list(settings.bactabolize_servers),
                    "gateway": bactabolize_gateway,
                    "executor": gem_build_executor,
                },
            }

            # 6. 创建任务调度器
            scheduler = TaskScheduler(
                registry=registry,
            )

            # 7. 启动任务调度器
            await scheduler.run()

    finally:
        # 8. 释放数据库连接池
        await async_engine.dispose()


if __name__ == "__main__":
    run_async(main())