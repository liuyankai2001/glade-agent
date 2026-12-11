from enum import StrEnum


class VerificationCodeStatus(StrEnum):
    SENDING = "sending"  # 已受理，正在发邮件
    ACTIVE = "active"    # 阿里云已接受发信，可在有效期内验码
    FAILED = "failed"    # 发信失败
    USED = "used"        # 注册或改密等操作已成功提交，验证码已用

class VerificationCodePurpose(StrEnum):
    REGISTER = "register"