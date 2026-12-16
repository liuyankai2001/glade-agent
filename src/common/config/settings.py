from pathlib import Path
from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings,SettingsConfigDict
from pathlib import Path


ENV_FILE = Path(__file__).resolve().parents[3] / ".env"

class Settings(BaseSettings):
    database_url:str
    jwt_secret:str = Field(description="jwt加密的密钥")
    jwt_algorithm:str = Field("HS256")
    api_host:str = Field("0.0.0.0",description="访问域名限制")
    api_port:int = Field(8000,description="访问域名限制")
    cors_origins:list[str] = Field(["http://localhost:5173","http://127.0.0.1:5173","http://localhost:5174","http://127.0.0.1:5174"],description="请求限制域白名单")
    # conversation_idle_timeout_minutes:int = Field(30,description="AI模式下的会话超时时间")
    # message_merge_delay_ms:int = Field(800,description="轮次收集消息的固定时间窗口")



    smtp_host:str = Field("smtpdm.aliyun.com")
    smtp_port:int = Field(465)
    smtp_username:str = Field("lyank01@163.com")
    smtp_password:str
    cooldown_seconds:int = Field(60,description="邮件发送间隔")
    verification_code_expired:int = Field(300,description="验证码有效时间")

    access_token_ttl_minutes: int = Field(15, gt=0)
    refresh_token_ttl_days: int = Field(7, gt=0)
    normal_session_ttl_hours: int = Field(
        8, gt=0, description="普通登录会话有效期（小时）"
    )

    # MinIO 配置
    minio_endpoint: str = Field(description="MinIO 服务地址")
    minio_access_key: str = Field(description="MinIO 访问密钥")
    minio_secret_key: str = Field(description="MinIO 私有密钥")
    minio_secure: bool = Field(False, description="是否启用 HTTPS")
    minio_bucket_name: str = Field("glade", description="MinIO 存储桶名称")

    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")


@lru_cache
def get_settings():
    return Settings() # type:ignore

if __name__ == '__main__':
    print(ENV_FILE)