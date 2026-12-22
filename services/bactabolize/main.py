"""Bactabolize 单实例 HTTP 服务。"""

from __future__ import annotations

import asyncio
import gzip
import logging
import os
import shutil
import signal
import tempfile
import threading
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from python_multipart.exceptions import MultipartParseError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

if __package__:
    from .preparation import GENE_TOKEN, MappingConflict, apply_spontaneous_gene_mapping
else:  # 镜像使用 uvicorn main:app 启动
    from preparation import GENE_TOKEN, MappingConflict, apply_spontaneous_gene_mapping

logger = logging.getLogger(__name__)
COMMAND = ("bactabolize", "draft_model")
TIMEOUT_SECONDS = float(os.getenv("BACTABOLIZE_JOB_TIMEOUT_SECONDS", "1800"))
UPLOAD_LIMIT_BYTES = int(os.getenv("BACTABOLIZE_UPLOAD_LIMIT_BYTES", "67108864"))
INPUTS = {
    "reference_model_file": ("reference.json", "--ref_model_fp"),
    "reference_genome_file": ("reference.gbff", "--ref_genbank_fp"),
    "target_genome_file": ("target.gbff", "--assembly_fp"),
}

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
build_lock = threading.Lock()


class Parameters(BaseModel):
    """计算参数与服务端预处理选项，路径由服务端生成。"""

    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    min_coverage: Optional[float] = Field(None, ge=0, le=100)
    min_pident: Optional[float] = Field(None, ge=0, le=100)
    min_ppos: Optional[float] = Field(None, ge=0, le=100)
    media_type: Optional[Literal[
        "bg11", "cdm_mendoza", "lb_carveme", "lb", "lb_SEED", "m9", "m9_SEED",
        "nutrient", "pmm5_mendoza", "pmm7_mendoza", "tsa", "tsa_sheep_blood",
    ]] = None
    atmosphere_type: Optional[Literal["aerobic", "anaerobic"]] = None
    biomass_reaction_id: Optional[str] = Field(None, min_length=1, pattern=r"^[^\s\x00]+$")
    no_reannotation: bool = False
    # 该字段只用于预处理，不得通过 arguments() 传入官方命令行。
    spontaneous_gene_mapping: dict[str, str] = Field(default_factory=dict, exclude=True)

    @field_validator("spontaneous_gene_mapping")
    @classmethod
    def validate_gene_mapping(cls, mapping: dict[str, str]) -> dict[str, str]:
        for pair in mapping.items():
            for token in pair:
                if not GENE_TOKEN.fullmatch(token) or token.lower() in {"and", "or"}:
                    raise ValueError("映射的键和值必须是单个基因标识")
        return mapping

    def arguments(self) -> list[str]:
        values = self.model_dump(exclude_none=True, exclude={"no_reannotation"})
        args = [f"--{key}={value}" for key, value in values.items()]
        if self.no_reannotation:
            args.append("--no_reannotation")
        return args


def error(status: int, code: str, message: str, **details) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"status_code": status, "message": message, "data": {"error_code": code, **details}},
    )


@app.get("/health")
async def health():
    available = shutil.which(COMMAND[0]) is not None
    status = "busy" if build_lock.locked() else "idle"
    code = 200 if available else 503
    return JSONResponse(
        status_code=code,
        content={
            "status_code": code,
            "message": "服务正常" if available else "计算服务不可用",
            "data": {"service": "bactabolize", "status": status if available else "unavailable"},
        },
    )


class BuildSlot:
    """在读取请求体前占用实例，直到响应发送结束才清理文件并解锁。"""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST" or scope["path"] != "/v1/build":
            return await self.app(scope, receive, send)
        if not shutil.which(COMMAND[0]):
            return await error(503, "SERVICE_UNAVAILABLE", "计算服务不可用")(scope, receive, send)
        if not build_lock.acquire(blocking=False):
            return await error(503, "SERVICE_BUSY", "当前实例正在执行任务")(scope, receive, send)
        try:
            with tempfile.TemporaryDirectory(prefix="bactabolize-") as directory:
                Request(scope).state.workdir = Path(directory)
                await self.app(scope, receive, send)
        finally:
            build_lock.release()


app.add_middleware(BuildSlot)


class FileTooLarge(MultiPartException):
    pass


class BuildFormParser(MultiPartParser):
    """按表单分段计数，在超限的分块写入临时文件前终止上传。"""

    def on_part_begin(self):
        self.part_size = 0
        super().on_part_begin()

    def on_part_data(self, data: bytes, start: int, end: int):
        self.part_size += end - start
        if self.part_size > UPLOAD_LIMIT_BYTES:
            raise FileTooLarge("上传文件过大")
        super().on_part_data(data, start, end)


async def run_build(workdir: Path, args: list[str]) -> int:
    # COBRApy 会在导入时创建缓存，和本次请求的中间文件一起清理。
    env = dict(os.environ, TMPDIR=str(workdir), XDG_CACHE_HOME=str(workdir / ".cache"))
    # Linux 中让计算程序和它启动的子进程共享一个独立进程组。
    process = await asyncio.create_subprocess_exec(
        *COMMAND, *args, cwd=workdir, env=env, start_new_session=os.name == "posix"
    )
    try:
        return await asyncio.wait_for(process.wait(), timeout=TIMEOUT_SECONDS)
    finally:
        if process.returncode is None:
            if os.name == "posix":
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()
            await process.wait()


def save_input(upload: UploadFile, destination: Path):
    with destination.open("wb") as output:
        shutil.copyfileobj(upload.file, output)


def compress_model(model: Path, archive: Path):
    with model.open("rb") as source, gzip.open(archive, "wb") as output:
        shutil.copyfileobj(source, output)


@app.post("/v1/build")
async def build(request: Request):
    workdir = request.state.workdir
    args = []
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "multipart/form-data":
        return error(422, "INVALID_INPUT", "请使用 multipart/form-data 上传文件")
    parser = BuildFormParser(request.headers, request.stream(), max_files=3, max_fields=1)
    try:
        form = await parser.parse()
    except FileTooLarge:
        return error(413, "FILE_TOO_LARGE", "文件超过上传大小限制")
    except (MultiPartException, MultipartParseError):
        return error(422, "INVALID_INPUT", "上传表单格式错误")

    try:
        if set(form) - INPUTS.keys() - {"parameters"}:
            return error(422, "INVALID_INPUT", "存在未知表单字段")
        parameters = Parameters.model_validate_json(form.get("parameters", "{}"))
        for field, (filename, option) in INPUTS.items():
            upload = form.get(field)
            suffix = Path(filename).suffix
            if (
                not isinstance(upload, UploadFile)
                or not upload.size
                or not upload.filename.lower().endswith(suffix)
            ):
                return error(422, "INVALID_INPUT", f"{field} 必须为非空的 {suffix} 文件")
            await asyncio.to_thread(save_input, upload, workdir / filename)
            args.extend([option, filename])
    except ValidationError:
        return error(422, "INVALID_PARAMETERS", "parameters 格式或字段错误")
    finally:
        await form.close()

    if parameters.spontaneous_gene_mapping:
        model_path = workdir / INPUTS["reference_model_file"][0]
        preparation = asyncio.create_task(asyncio.to_thread(
            apply_spontaneous_gene_mapping, model_path, parameters.spontaneous_gene_mapping
        ))
        try:
            await asyncio.shield(preparation)
        except asyncio.CancelledError:
            # 等待后台写入完毕，再交由 BuildSlot 清理工作目录。
            await asyncio.gather(preparation, return_exceptions=True)
            raise
        except MappingConflict as exc:
            return error(422, "MAPPING_CONFLICT", str(exc))
        except (ValueError, KeyError, TypeError):
            return error(422, "INVALID_INPUT", "参考模型 JSON 或基因规则格式错误")

    args.extend(["--output_fp", "draft"])
    args.extend(parameters.arguments())
    try:
        code = await run_build(workdir, args)
    except asyncio.TimeoutError:
        return error(504, "BUILD_TIMEOUT", "模型构建超时")
    except OSError:
        logger.exception("无法运行 Bactabolize")
        return error(503, "SERVICE_UNAVAILABLE", "计算服务不可用")

    # 官方程序在导出模型后评估，101 表示评估未通过，保留原始退出码。
    if code not in (0, 101):
        return error(500, "BUILD_FAILED", "模型构建失败", exit_code=code)
    model = workdir / "draft_model.json"
    if not model.is_file() or model.stat().st_size == 0:
        return error(500, "OUTPUT_MISSING", "未生成模型文件", exit_code=code)
    archive = workdir / "draft_model.json.gz"
    await asyncio.to_thread(compress_model, model, archive)
    return FileResponse(
        archive, media_type="application/gzip", filename=archive.name,
        headers={"X-Bactabolize-Exit-Code": str(code)},
    )
