from collections.abc import Awaitable, Callable

from src.app.models.gem_build_tasks import GemBuildTask
from src.executors.schemas import GemBuildInput


async def build_gem_build_input(
    detail: GemBuildTask,
    get_file_keys: Callable[[list[int]], Awaitable[dict[int, str]]],
) -> GemBuildInput:
    """组装 GEM 模型构建执行参数"""

    # 1. 获取三个输入文件 ID
    file_ids = [
        detail.reference_model_file_id,
        detail.reference_genome_file_id,
        detail.target_genome_file_id,
    ]

    # 2. 批量查询文件存储路径
    file_keys = await get_file_keys(file_ids)

    # 3. 组装并返回执行器输入对象
    return GemBuildInput(
        reference_model_key=file_keys[detail.reference_model_file_id],
        reference_genome_key=file_keys[detail.reference_genome_file_id],
        target_genome_key=file_keys[detail.target_genome_file_id],
        parameters=detail.parameters,
    )