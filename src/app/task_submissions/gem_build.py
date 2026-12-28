import asyncio
from mimetypes import guess_type
from pathlib import PureWindowsPath
from typing import Annotated, Literal

from fastapi import UploadFile
from minio.error import MinioException
from urllib3.exceptions import HTTPError
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.app.models.enums import ResourceCategory, ResourceSource
from src.app.models.files import File
from src.app.models.resources import Resource
from src.common.utils.common_utils import calculate_file_sha256
from src.gateways.minio_gateway import MinioGateway

from .SubmissionError import SubmissionError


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


class GemBuildSubmission(
    BaseModel,
    extra="forbid",
    str_strip_whitespace=True,
):
    """GEM 模型构建提交参数"""

    model_name: str = Field(min_length=1, max_length=40)
    reference_model: FileRef
    reference_genome: FileRef
    target_genome: FileRef
    parameters: dict | None = None

async def prepare_gem_build(
    session: AsyncSession,
    minio_gateway: MinioGateway,
    owner_id: int,
    inputs: dict,
    files: list[UploadFile],
) -> dict:
    """处理 GEM 构建输入文件，组装任务入库参数"""

    # 1. 解析前端提交参数
    try:
        data = GemBuildSubmission.model_validate(inputs)

    except ValidationError as exc:
        raise SubmissionError(
            422,
            "INVALID_INPUT",
            "请检查模型名称和三份资料。",
        ) from exc

    # 2. 获取三个文件的选择信息
    refs = [
        data.reference_model,
        data.reference_genome,
        data.target_genome,
    ]

    # 3. 检查本地文件编号
    indexes = sorted(
        ref.file_index
        for ref in refs
        if ref.kind == "local"
    )

    if indexes != list(range(len(files))):
        raise SubmissionError(
            422,
            "INVALID_INPUT",
            "上传文件和编号不匹配。",
        )

    # 4. 逐个获取文件 ID
    file_ids = []

    for ref in refs:

        # 判断当前文件是否为参考模型
        is_model = ref is data.reference_model

        # 本地文件：上传并获取文件 ID
        if ref.kind == "local":

            suffix = ".json" if is_model else ".gbff"

            file_id = await upload_file(
                session,
                minio_gateway,
                files[ref.file_index],
                suffix,
            )

        # 资料库文件：直接查询文件 ID
        else:

            category = (
                ResourceCategory.GEM
                if is_model
                else ResourceCategory.GENOME
            )

            file_id = await get_file_id(
                session,
                owner_id,
                ref,
                category,
            )

        file_ids.append(file_id)

    # 5. 获取三个文件 ID
    model_id, reference_id, target_id = file_ids

    # 6. 返回任务创建参数
    return {
        "model_name": data.model_name,
        "reference_model_file_id": model_id,
        "reference_genome_file_id": reference_id,
        "target_genome_file_id": target_id,
        "parameters": data.parameters,
    }

async def upload_file(
    session: AsyncSession,
    minio_gateway: MinioGateway,
    upload: UploadFile,
    suffix: str,
) -> int:
    """上传本地文件并返回文件 ID"""

    # 1. 获取文件名并检查基本格式
    name = PureWindowsPath(upload.filename or "").name

    if (
        not upload.size
        or len(name) > 255
        or not name.lower().endswith(suffix)
    ):
        raise SubmissionError(
            422,
            "INVALID_INPUT",
            f"请选择有效的 {suffix} 文件。",
        )

    # 2. 计算文件 SHA256
    sha = await asyncio.to_thread(
        calculate_file_sha256,
        upload.file,
    )

    # 3. 生成 MinIO 存储路径
    object_key = f"objects/{sha[:2]}/{sha}"

    content_type = (
        guess_type(name)[0]
        or "application/octet-stream"
    )

    # 4. 去重上传 MinIO
    try:
        await minio_gateway.upload_if_absent(
            object_name=object_key,
            file=upload.file,
            size=upload.size,
            content_type=content_type,
        )

    except (MinioException, HTTPError, OSError) as exc:
        raise SubmissionError(
            503,
            "UNAVAILABLE",
            "文件存储服务暂不可用。",
        ) from exc

    # 5. 创建文件记录
    record = File(
        filename=name,
        sha256=sha,
        size_bytes=upload.size,
        content_type=content_type,
        storage_type="minio",
        object_key=object_key,
    )

    # 6. 登记数据库并返回文件 ID
    async with session.begin():

        session.add(record)

        await session.flush()

        return record.id

async def get_file_id(
    session: AsyncSession,
    owner_id: int,
    ref: ResourceRef,
    category: ResourceCategory,
) -> int:
    """获取资料库文件 ID"""

    # 1. 查询用户可访问的资料
    stmt = (
        select(
            Resource.file_id,
            Resource.category,
        )
        .join(File, Resource.file_id == File.id)
        .where(
            Resource.id == ref.resource_id,

            or_(
                Resource.source == ResourceSource.SYSTEM,

                and_(
                    Resource.source == ResourceSource.PERSONAL,
                    Resource.owner_id == owner_id,
                ),
            ),

            File.storage_type == "minio",
            File.object_key != "",
        )
    )

    # 2. 执行查询
    async with session.begin():

        result = await session.execute(stmt)

        row = result.one_or_none()

    # 3. 检查查询结果
    if row is None:
        raise SubmissionError(
            404,
            "NOT_FOUND",
            "资料不存在或无权访问。",
        )

    if row.file_id != ref.file_id:
        raise SubmissionError(
            409,
            "SOURCE_CHANGED",
            "资料已更换，请重新选择。",
        )

    if row.category != category:
        raise SubmissionError(
            422,
            "INVALID_INPUT",
            "资料分类不匹配。",
        )

    # 4. 返回已有文件 ID
    return row.file_id