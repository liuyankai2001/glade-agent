from src.app.task_outputs.gem_build import build_gem_build_outputs
from src.app.models.enums import TaskType

OUTPUT_BUILDERS = {
    TaskType.GEM_BUILD: build_gem_build_outputs,
}