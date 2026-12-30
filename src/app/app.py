from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.common.config.settings import get_settings
from src.app.routers import auth, resources, tasks, projects
from contextlib import asynccontextmanager

from src.infra.http.http_client import create_http_client


@asynccontextmanager
async def lifespan(app: FastAPI):
    """管理 FastAPI 应用生命周期"""

    async with create_http_client() as client:

        # 将客户端保存到应用状态中
        app.state.http_client = client

        print("HTTP 客户端是否关闭：", client.is_closed)

        yield

    print("HTTP 客户端是否关闭：", client.is_closed)


app = FastAPI(lifespan=lifespan)




app.include_router(auth.router)
app.include_router(resources.router)
app.include_router(tasks.router)
app.include_router(projects.router)


app.add_middleware(
    CORSMiddleware,
    allow_origins = get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*']
)
