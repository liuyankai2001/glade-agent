import asyncio
import selectors
from typing import Coroutine


def run_async(coro:Coroutine):
    """ 利用自己创建的时间循环线程执行协程对象 """

    asyncio.run(coro,loop_factory=lambda :asyncio.SelectorEventLoop(selectors.SelectSelector()))