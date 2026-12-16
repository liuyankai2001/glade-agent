from fastapi import APIRouter, UploadFile, Response, Form
from fastapi import status

from src.app.dependences import ResourceServiceDep, UserDep
from src.app.schemas import UploadResourceRequest, CommonResponse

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

