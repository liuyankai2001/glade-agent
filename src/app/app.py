from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.common.config.settings import get_settings
from src.app.routers import auth,resources

app = FastAPI()




app.include_router(auth.router)
app.include_router(resources.router)


app.add_middleware(
    CORSMiddleware,
    allow_origins = get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*']
)
