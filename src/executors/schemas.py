from dataclasses import dataclass, field


@dataclass(frozen=True)
class GemBuildInput:
    """GEM 模型构建任务的输入参数"""

    reference_model_key: str
    reference_genome_key: str
    target_genome_key: str
    parameters: dict | None = None

@dataclass(frozen=True)
class ExecutionArtifact:
    """执行器生成并保存到 MinIO 的单个结果文件"""

    role: str
    filename: str
    object_key: str
    sha256: str
    size_bytes: int
    content_type: str

@dataclass
class ExecutionResult:
    """执行器统一返回结果"""

    artifacts: list[ExecutionArtifact] = field(default_factory=list)
    data: dict = field(default_factory=dict)