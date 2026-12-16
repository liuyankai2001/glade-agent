from fastapi import UploadFile
from pydantic import BaseModel, Field,EmailStr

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