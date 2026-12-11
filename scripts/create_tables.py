import asyncio

from src.common.runtime.event_loop import run_async
from src.app.models.base import Base
from src.infra.postgresql_db.db import async_engine


async def main() -> None:
    try:
        async with async_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all, checkfirst=True)

        print("建表检查完成。")
    finally:
        await async_engine.dispose()


if __name__ == "__main__":
    run_async(main())