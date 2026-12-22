from enum import StrEnum


class VerificationCodeStatus(StrEnum):
    SENDING = "sending"  # 已受理，正在发邮件
    ACTIVE = "active"    # 阿里云已接受发信，可在有效期内验码
    FAILED = "failed"    # 发信失败
    USED = "used"        # 注册或改密等操作已成功提交，验证码已用

class VerificationCodePurpose(StrEnum):
    REGISTER = "register"


class ResourceSource(StrEnum):
    SYSTEM = "system"  # 系统资料
    PERSONAL = "personal"  # 个人资料


class ResourceCategory(StrEnum):
    GEM = "gem"                    # GEM 模型
    MEDIUM = "medium"              # 培养基
    GENOME = "genome"              # 基因组
    PROTEIN = "protein"            # 蛋白质序列
    PROMOTER = "promoter"          # 启动子
    TERMINATOR = "terminator"      # 终止子
    RBS = "rbs"                    # RBS
    REPLICATION = "replication"    # 复制模块库
    RESISTANCE = "resistance"      # 抗性模块库
    GAP = "gap"                    # 间隔区段


class TaskStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


class TaskSource(StrEnum):
    MANUAL = "manual"
    AGENT = "agent"


class TaskType(StrEnum):
    GEM_BUILD = "gem_build"


TASK_TYPE_NAMES = {
    TaskType.GEM_BUILD: "GEM 模型构建",
}
