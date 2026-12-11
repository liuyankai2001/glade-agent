from fastapi import APIRouter,status,HTTPException

from src.app.erros import SendEmailError
from src.app.erros import EmailCodeCooldownError
from src.app.schemas import RegisterEmailCodeRequest,RegisterEmailCodeResponse
from src.app.dependences import AuthServiceDep

router = APIRouter(prefix="/api/auth", tags=["auth"])



@router.post("/register/email-code")
async def register_email_code(payload: RegisterEmailCodeRequest,auth_service:AuthServiceDep):
    try:
        retry_after_seconds = await auth_service.send_register_email_code(payload.email)
    except EmailCodeCooldownError as e:  # 用户刷新后又点击发送
        return RegisterEmailCodeResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            message="请稍候重试",
            retry_after_seconds=e.retry_after_seconds
        )
    except SendEmailError as e:
        return RegisterEmailCodeResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            message="验证码发送失败，请稍后重试。",
            retry_after_seconds=0
        )

    return RegisterEmailCodeResponse(
        status_code=status.HTTP_200_OK,
        message="发送成功！",
        retry_after_seconds=retry_after_seconds
    )
