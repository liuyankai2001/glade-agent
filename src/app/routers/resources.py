from fastapi import APIRouter, UploadFile, Response, Form, Query
from fastapi import status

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
