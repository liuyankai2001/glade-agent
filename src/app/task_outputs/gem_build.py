from src.app.models.artifacts import Artifact
from src.app.models.enums import ResourceCategory, ResourceSource
from src.app.models.gem_build_tasks import GemBuildTask
from src.app.models.resources import Resource


def build_gem_build_outputs(
    owner_id: int,
    detail: GemBuildTask,
    artifacts: list[Artifact],
) -> list[Resource]:
    """为 GEM 模型产物组装个人资料记录"""

    # 1. 初始化资料列表
    resources: list[Resource] = []

    # 2. 遍历任务产物
    for artifact in artifacts:

        # 3. 只将 GEM 模型加入个人资料库
        if artifact.role != "gem_model":
            continue

        # 4. 创建资料对象
        resource = Resource(
            owner_id=owner_id,
            file_id=artifact.file_id,
            category=ResourceCategory.GEM.value,
            source=ResourceSource.PERSONAL.value,
            name=detail.model_name,
        )

        resources.append(resource)

    # 5. 返回需要登记的资料列表
    return resources