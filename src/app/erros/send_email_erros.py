

# 验证码冷却期错误
class EmailCodeCooldownError(Exception):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__(f"请在 {retry_after_seconds} 秒后重试。")
        self.retry_after_seconds = retry_after_seconds

class SendEmailError(Exception):
    pass