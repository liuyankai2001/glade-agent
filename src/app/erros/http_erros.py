
class HttpxError(Exception):
    pass


class BactabolizeError(HttpxError):
    """Bactabolize 服务调用异常"""

    def __init__(
        self,
        error_code: str,
        message: str,
        *,
        status_code: int | None = None,
        exit_code: int | None = None,
    ):
        super().__init__(message)

        self.error_code = error_code
        self.status_code = status_code
        self.exit_code = exit_code