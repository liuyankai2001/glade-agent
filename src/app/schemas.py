from fastapi import UploadFile
from pydantic import BaseModel, Field, EmailStr, ConfigDict
from datetime import datetime
from typing import Annotated, Literal

from src.app.models.enums import ResourceCategory, ResourceSource, TaskSource, TaskType, TaskStatus
from src.app.models.enums import ResourceCategory


class RegisterEmailCodeRequest(BaseModel):
    email: EmailStr = Field(min_length=1, max_length=254)


class RegisterEmailCodeResponse(BaseModel):
    status_code: int
    message: str
    retry_after_seconds: int = Field(ge=0)


class RegisterRequest(BaseModel):
    username:str = Field(min_length=1, max_length=32, pattern=r"\S")
    email:EmailStr = Field(min_length=1, max_length=254)
    email_code:str = Field(pattern=r"^[0-9]{6}$")
    password:str = Field(min_length=4, max_length=128, repr=False)

class RegisterResponse(BaseModel):
    access_token:str|None = None
    status_code:int
    message:str


class RefreshResponse(BaseModel):
    status_code: int
    message: str
    access_token: str | None = None


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=32, pattern=r"\S")
    password: str = Field(min_length=1, max_length=128, repr=False)
    remember_me: bool = False


class LoginResponse(BaseModel):
    status_code: int
    message: str
    access_token: str | None = None

class MeResponse(BaseModel):
    status_code: int
    message: str
    id: int
    username: str
    email: EmailStr | None


class UploadResourceRequest(BaseModel):
    """上传资料请求"""

    file: UploadFile
    name: str = Field(min_length=1)
    category: ResourceCategory
    note: str = ""

class CommonResponse(BaseModel):
    """通用操作响应"""

    status_code: int
    message: str


class ListResourcesRequest(BaseModel):
    """获取资料列表请求"""

    source: ResourceSource
    category: ResourceCategory | None = None
    q: str | None = None
    sort: Literal["updated_desc", "updated_asc", "name_asc"] = "updated_desc"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=30, ge=1, le=100)

class ResourceListItem(BaseModel):
    """单条资料摘要"""

    id: int
    file_id: int
    source: ResourceSource
    category: ResourceCategory
    name: str | None
    filename: str
    size_bytes: int
    updated_at: datetime
    note:str|None

class ResourceListData(BaseModel):
    """资料列表数据"""

    items: list[ResourceListItem]
    total: int
    page: int
    page_size: int
    scope_total: int

class ListResourcesResponse(CommonResponse):
    """获取资料列表响应"""

    data: ResourceListData

class GetResourceContentResponse(CommonResponse):
    """获取资料内容响应"""

    content: str


class UpdateResourceRequest(BaseModel):
    """修改资料请求"""
    name: str | None = Field(default=None, pattern=r"\S")
    sequence: str | None = Field(default=None, pattern=r"\S", repr=False)
    note: str | None = None
    file_id: int | None = Field(default=None, gt=0)

class CopyResourceRequest(BaseModel):
    """复制系统资料请求"""

    file_id: int = Field(gt=0)


class ResourceRef(BaseModel, extra="forbid"):
    """资料库文件引用"""

    kind: Literal["resource"]
    resource_id: int = Field(gt=0, le=2147483647)
    file_id: int = Field(gt=0, le=2147483647)


class LocalRef(BaseModel, extra="forbid"):
    """本地上传文件引用"""

    kind: Literal["local"]
    file_index: int = Field(ge=0, strict=True)


# 一个文件可以来自资料库，也可以来自本地
FileRef = Annotated[
    ResourceRef | LocalRef,
    Field(discriminator="kind"),
]


class GemBuildTaskPayload(BaseModel):
    """GEM 模型构建任务的创建参数"""

    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        str_strip_whitespace=True,
    )

    model_name: str = Field(min_length=1, max_length=40)
    reference_model_file_id: int = Field(gt=0)
    reference_genome_file_id: int = Field(gt=0)
    target_genome_file_id: int = Field(gt=0)
    parameters: dict | None = None


class TaskSummary(BaseModel):
    """任务基本信息"""

    id: int
    project_id: int | None
    source: TaskSource
    task_type: TaskType
    title: str
    status: TaskStatus
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class TaskArtifact(BaseModel):
    """任务产物信息"""

    file_id: int
    role: str
    filename: str


class TaskDetail(TaskSummary):
    """任务详细信息"""

    server_id: str | None
    error_code: str | None
    error_message: str | None
    payload: dict
    result_data: dict | None
    artifacts: list[TaskArtifact]

class TaskListData(BaseModel):
    """任务列表数据"""

    items: list[TaskSummary]
    total: int
    page: int
    page_size: int

class QueuedTask(BaseModel):
    """等待调度的任务"""

    task_id: int
    task_type: TaskType


class ProjectSummary(BaseModel):
    """单个项目的摘要信息"""

    id: str
    name: str
    created_at: datetime
    updated_at: datetime


class ProjectFileSummary(BaseModel):
    """项目当前选用的文件摘要"""

    file_id: int
    name: str
    filename: str
    size_bytes: int


class ProjectDetail(ProjectSummary):
    """项目详情及当前使用的两份文件"""

    gem: ProjectFileSummary
    medium: ProjectFileSummary


class ProjectListData(BaseModel):
    """项目列表数据"""

    items: list[ProjectSummary]
    next_cursor: str | None

class ListProjectsResponse(CommonResponse):
    """获取项目列表响应"""

    data: ProjectListData


class CreateProjectRequest(
    BaseModel,
    extra="forbid",
    str_strip_whitespace=True,
):
    """创建项目请求"""

    name: str = Field(default="", max_length=40)

    # GEM 模型
    gem_resource_id: int | None = Field(default=None, gt=0, le=2147483647)
    gem_file_id: int | None = Field(default=None, gt=0, le=2147483647)
    gem_file: UploadFile | None = None

    # 培养基
    medium_resource_id: int | None = Field(default=None, gt=0, le=2147483647)
    medium_file_id: int | None = Field(default=None, gt=0, le=2147483647)
    medium_file: UploadFile | None = None


class CreateProjectResponse(CommonResponse):
    """创建项目响应"""

    data: ProjectSummary


class RenameProjectRequest(
    BaseModel,
    extra="forbid",
    str_strip_whitespace=True,
):
    """修改项目名称请求"""

    name: str = Field(min_length=1, max_length=40)


ProjectFileSlot = Literal["gem", "medium"]


class ChangeProjectFileRequest(BaseModel, extra="forbid"):
    """更换项目中的一份资料"""

    resource_id: int | None = Field(default=None, gt=0, le=2147483647)
    file_id: int | None = Field(default=None, gt=0, le=2147483647)
    file: UploadFile | None = None
