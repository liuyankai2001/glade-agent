import logging


def _create_logger() -> logging.Logger:
    """创建全局日志器"""

    # 1. 创建日志器
    logger = logging.getLogger("glade")
    logger.setLevel(logging.DEBUG)

    # 2. 禁止向父级日志器传播，避免重复打印
    logger.propagate = False

    # 3. 创建控制台处理器
    console_handler = logging.StreamHandler()

    # 4. 创建日志格式化器
    formatter = logging.Formatter(
        fmt=(
            "%(asctime)s.%(msecs)03d | "
            "%(levelname)-8s | "
            "%(filename)s:%(lineno)d | "
            "%(funcName)s | "
            "%(message)s"
        ),
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # 5. 设置日志格式
    console_handler.setFormatter(formatter)

    # 6. 注册处理器
    logger.addHandler(console_handler)

    return logger


# 全局共享日志器
logger = _create_logger()