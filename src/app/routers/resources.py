from pathlib import PureWindowsPath
from urllib.parse import quote
from fastapi import APIRouter, UploadFile, Response, Form, Query
from fastapi import status
from fastapi import Path
from starlette.responses import StreamingResponse

from src.app.schemas import GetResourceContentResponse, UpdateResourceRequest, CopyResourceRequest
from src.app.erros.resource_erros import (
    ResourceNotFoundError,
    ResourceChangedError,
    ResourcePreviewError
)
from src.app.dependences import ResourceServiceDep, UserDep
from src.app.schemas import UploadResourceRequest, CommonResponse, ListResourcesRequest,ListResourcesResponse

router = APIRouter(prefix="/api/resources", tags=["resources"])


@router.post("/upload-resource")
async def upload_resource(
    response: Response,
    user: UserDep,
    resource_service: ResourceServiceDep,
    payload: UploadResourceRequest = Form(
        media_type="multipart/form-data"
    )
):
    # 1. 调用资料上传服务
    try:
        await resource_service.upload_resource(
            user_id=user.id,
            file=payload.file,
            name=payload.name,
            category=payload.category,
            note=payload.note
        )
    except Exception:
        response.status_code = 500
        return CommonResponse(
            status_code=response.status_code,
            message="资料上传失败，请稍后重试！"
        )

    # 2. 返回上传成功
    response.status_code = status.HTTP_201_CREATED

    return CommonResponse(
        status_code=response.status_code,
        message="资料上传成功！"
    )

@router.get("/list/resources")
async def list_resources(
        response: Response,
        user:UserDep,
        resource_service: ResourceServiceDep,
        payload:ListResourcesRequest=Query()
):
    # 1. 调用资料列表查询服务
    try:
        data = await resource_service.list_resources(
            user_id=user.id,
            source=payload.source,
            category=payload.category,
            q=payload.q,
            sort=payload.sort,
            page=payload.page,
            page_size=payload.page_size
        )
    except Exception:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR

        return CommonResponse(
            status_code=response.status_code,
            message="获取资料列表失败，请稍后重试！"
        )

    # 2. 返回资料列表
    response.status_code = status.HTTP_200_OK

    return ListResourcesResponse(
        status_code=response.status_code,
        message="获取资料列表成功！",
        data=data
    )

@router.get("/{resource_id}/content")
async def get_resource_content(
        response: Response,
        user: UserDep,
        resource_service: ResourceServiceDep,
        resource_id: int = Path(gt=0),
        file_id: int = Query(gt=0)
):
    # 1. 调用资料内容获取服务
    try:
        content = await resource_service.get_resource_content(
            user_id=user.id,
            resource_id=resource_id,
            file_id=file_id
        )

    except ResourceNotFoundError:
        response.status_code = status.HTTP_404_NOT_FOUND
        return CommonResponse(
            status_code=response.status_code,
            message="资料不存在！"
        )

    except ResourceChangedError:
        response.status_code = status.HTTP_409_CONFLICT
        return CommonResponse(
            status_code=response.status_code,
            message="资料内容已发生变化，请刷新后重试！"
        )

    except ResourcePreviewError as e:
        response.status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
        return CommonResponse(
            status_code=response.status_code,
            message=str(e)
        )

    except Exception:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return CommonResponse(
            status_code=response.status_code,
            message="获取资料内容失败，请稍后重试！"
        )

    # 2. 返回资料内容
    response.status_code = status.HTTP_200_OK

    return GetResourceContentResponse(
        status_code=response.status_code,
        message="获取资料内容成功！",
        content=content
    )


@router.patch("/update-resource/{resource_id}", response_model=CommonResponse)
async def update_resource(
        payload: UpdateResourceRequest,
        response: Response,
        user: UserDep,
        resource_service: ResourceServiceDep,
        resource_id: int = Path(gt=0)
):
    # 1. 校验是否提供了需要修改的字段
    if payload.name is None and payload.sequence is None and payload.note is None:
        response.status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
        return CommonResponse(
            status_code=response.status_code,
            message="至少需要提供一个修改字段！"
        )

    # 新增：修改序列时必须提供 file_id
    if payload.sequence is not None and payload.file_id is None:
        response.status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
        return CommonResponse(
            status_code=response.status_code,
            message="修改序列时必须提供文件ID！"
        )

    # 2. 调用资料修改服务
    try:
        await resource_service.update_resource(
            user_id=user.id,
            resource_id=resource_id,
            name=payload.name,
            sequence=payload.sequence,
            note=payload.note,
            file_id=payload.file_id  # 新增
        )

    except ResourceNotFoundError:
        response.status_code = status.HTTP_404_NOT_FOUND
        message = "资料不存在！"

    # 新增：捕获文件版本冲突异常
    except ResourceChangedError:
        response.status_code = status.HTTP_409_CONFLICT
        message = "资料内容已发生变化，请刷新后重试！"

    except Exception:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        message = "资料修改失败，请稍后重试！"

    else:
        response.status_code = status.HTTP_200_OK
        message = "资料修改成功！"

    # 3. 返回响应
    return CommonResponse(
        status_code=response.status_code,
        message=message
    )

@router.delete("/{resource_id}")
async def delete_resource(
        response: Response,
        user: UserDep,
        resource_service: ResourceServiceDep,
        resource_id: int = Path(gt=0)
):
    # 1. 调用资料删除服务
    try:
        await resource_service.delete_resource(
            user_id=user.id,
            resource_id=resource_id
        )

    except ResourceNotFoundError:
        response.status_code = status.HTTP_404_NOT_FOUND
        return CommonResponse(
            status_code=response.status_code,
            message="资料不存在！"
        )

    except Exception:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        message = "资料删除失败，请稍后重试！"

    else:
        # 2. 删除成功，返回 204
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    # 3. 删除失败，返回错误信息
    return CommonResponse(
        status_code=response.status_code,
        message=message
    )

@router.get("/download-resource/{resource_id}")
async def download_resource(
        response:Response,
        user:UserDep,
        resource_service: ResourceServiceDep,
        resource_id: int = Path(gt=0),
        file_id:int = Query(gt=0)
):
    try:
        stream,filename,size_bytes = await resource_service.download_resource(user.id,resource_id,file_id)

    except ResourceChangedError:
        response.status_code = status.HTTP_409_CONFLICT
        return CommonResponse(
            status_code=response.status_code,
            message="资料内容已发生变化，请刷新后重试！"
        )

    except ResourceNotFoundError:
        response.status_code = status.HTTP_404_NOT_FOUND
        return CommonResponse(
            status_code=response.status_code,
            message="资料不存在！"
        )

    except Exception as e:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return CommonResponse(
            status_code=response.status_code,
            message="下载资源不可用，请稍后重试"
        )
    filename = PureWindowsPath(filename).name
    encoded_name = quote(filename, safe="")

    return StreamingResponse(
        content=stream,
        media_type="application/octet-stream",
        headers = {
            "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}",
            "Content-Length": str(size_bytes),
            "Cache-Control": "private, no-store"
        }
    )

@router.post(
    "/copy-resource/{resource_id}",
    response_model=CommonResponse,
    status_code=status.HTTP_201_CREATED
)
async def copy_resource(
        payload: CopyResourceRequest,
        response: Response,
        user: UserDep,
        resource_service: ResourceServiceDep,
        resource_id: int = Path(gt=0)
):
    # 1. 调用资料复制服务
    try:
        await resource_service.copy_resource(
            user_id=user.id,
            resource_id=resource_id,
            file_id=payload.file_id
        )

    except ResourceNotFoundError:
        response.status_code = status.HTTP_404_NOT_FOUND
        message = "系统资料不存在！"

    except ResourceChangedError:
        response.status_code = status.HTTP_409_CONFLICT
        message = "资料内容已发生变化，请刷新后重试！"

    except Exception:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        message = "资料复制失败，请稍后重试！"

    else:
        response.status_code = status.HTTP_201_CREATED
        message = "资料复制成功！"

    # 2. 返回响应
    return CommonResponse(
        status_code=response.status_code,
        message=message
    )