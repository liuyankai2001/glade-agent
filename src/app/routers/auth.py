from fastapi import APIRouter,status,Response,Cookie

from src.common.config.settings import get_settings
from src.app.erros.register_erros import InvalidRegistrationCodeError, UsernameAlreadyExistsError, EmailAlreadyExistsError
from src.app.erros.send_email_erros import SendEmailError,EmailCodeCooldownError
from src.app.schemas import RegisterEmailCodeRequest, RegisterEmailCodeResponse, RegisterRequest, RegisterResponse, \
    RefreshResponse
from src.app.dependences import AuthServiceDep

router = APIRouter(prefix="/api/auth", tags=["auth"])



@router.post("/register/email-code")
async def register_email_code(payload: RegisterEmailCodeRequest,response:Response,auth_service:AuthServiceDep):
    try:
        retry_after_seconds = await auth_service.send_register_email_code(payload.email)
    except EmailCodeCooldownError as e:  # 用户刷新后又点击发送
        response.status_code=status.HTTP_429_TOO_MANY_REQUESTS
        return RegisterEmailCodeResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            message="请稍候重试",
            retry_after_seconds=e.retry_after_seconds
        )
    except SendEmailError as e:
        response.status_code = status.HTTP_502_BAD_GATEWAY
        return RegisterEmailCodeResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            message="验证码发送失败，请稍后重试。",
            retry_after_seconds=0
        )

    response.status_code =status.HTTP_200_OK
    return RegisterEmailCodeResponse(
        status_code=status.HTTP_200_OK,
        message="发送成功！",
        retry_after_seconds=retry_after_seconds
    )


@router.post("/register")
async def register(payload:RegisterRequest,response: Response,auth_service:AuthServiceDep):
    try:
        access_token,refresh_token = await auth_service.register(
            username=payload.username,
            email=payload.email,
            email_code=payload.email_code,
            password=payload.password
        )

    except InvalidRegistrationCodeError:
        response.status_code = status.HTTP_400_BAD_REQUEST
        return RegisterResponse(
            status_code=response.status_code,
            message="验证码无效或已过期。",
        )

    except UsernameAlreadyExistsError:
        response.status_code = status.HTTP_409_CONFLICT
        return RegisterResponse(
            status_code=response.status_code,
            message="这个用户名已被占用。",
        )

    except EmailAlreadyExistsError:
        response.status_code = status.HTTP_409_CONFLICT
        return RegisterResponse(
            status_code=response.status_code,
            message="这个邮箱已注册。",
        )
    except Exception as e:
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return RegisterResponse(
            status_code=response.status_code,
            message="注册暂时失败，请稍后重试。",
        )

    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/api/auth",
        max_age=get_settings().refresh_token_ttl_days * 24 * 60 * 60
    )
    response.status_code = status.HTTP_201_CREATED

    return RegisterResponse(
        status_code=status.HTTP_201_CREATED,
        message="注册成功！",
        access_token=access_token,
    )


@router.post("/refresh")
async def refresh(response: Response,auth_service:AuthServiceDep,refresh_token: str | None = Cookie(default=None)):
    access_token = None
    if refresh_token:
        access_token = await auth_service.refresh(refresh_token)
    if access_token is None:

        response.status_code = status.HTTP_401_UNAUTHORIZED
        return RefreshResponse(
            status_code=response.status_code,
            message="登录已失效，请重新登录。",
        )

    return RefreshResponse(
        status_code=status.HTTP_200_OK,
        message="刷新成功！",
        access_token=access_token,
    )