from src.app.models.enums import TaskType
from src.app.task_inputs.gem_build import build_gem_build_input


# 任务类型 -> 执行参数组装函数
INPUT_BUILDERS = {
    TaskType.GEM_BUILD: build_gem_build_input,
}