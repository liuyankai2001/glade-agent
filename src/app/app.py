from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.common.config.settings import get_settings
from src.app.routers import auth

app = FastAPI()

app.include_router(auth.router)


app.add_middleware(
    CORSMiddleware,
    allow_origins = get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*']
)