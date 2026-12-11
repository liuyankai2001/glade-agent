from pydantic import BaseModel, Field


class RegisterEmailCodeRequest(BaseModel):
    email: str = Field(min_length=1, max_length=254)


class RegisterEmailCodeResponse(BaseModel):
    status_code: int
    message: str
    retry_after_seconds: int = Field(ge=0)