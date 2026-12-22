import asyncio
import json
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

import httpx

from src.app.erros.http_erros import BactabolizeError
from src.common.config.settings import get_settings


@dataclass(frozen=True)
class BactabolizeBuildResult:
    """Bactabolize 模型构建结果"""

    archive_path: Path
    exit_code: int


class BactabolizeGateway:
    """查询实例状态，提交构建并下载压缩包。解压和入库由执行器负责。"""

    def __init__(self, client: httpx.AsyncClient):
        self._client = client
        self._settings = get_settings()
        self._servers = self._settings.bactabolize_servers

    async def health(self, server_id: str) -> str:
        """查询指定 Bactabolize 实例的运行状态"""

        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 发送健康检查请求
        try:
            response = await self._client.get(
                f"{base_url}/health",
                timeout=3.0,
            )
        except httpx.RequestError:
            return "offline"

        # 3. 判断服务是否可用
        if response.status_code != 200:
            return "unavailable"

        # 4. 返回实例运行状态
        return response.json()["data"]["status"]

    @staticmethod
    async def _check_build_response(response: httpx.Response) -> None:
        """检查模型构建接口的响应"""

        # 1. 请求成功，继续处理文件下载
        if response.status_code == 200:
            return

        # 2. 读取错误响应体
        await response.aread()

        # 3. 解析错误信息
        try:
            body = response.json()
            data = body["data"]
            error_code = data["error_code"]
            message = body["message"]
        except (ValueError, KeyError, TypeError) as exc:
            raise BactabolizeError(
                "INVALID_RESPONSE",
                "Bactabolize 服务返回了无法识别的错误信息",
                status_code=response.status_code,
            ) from exc

        # 4. 抛出业务异常
        raise BactabolizeError(
            error_code=error_code,
            message=message,
            status_code=response.status_code,
            exit_code=data.get("exit_code"),
        )

    @staticmethod
    async def _download_archive(
        response: httpx.Response,
        output_dir: Path,
    ) -> BactabolizeBuildResult:
        """分块写入临时文件，下载完成后再替换正式压缩包。"""

        # 官方程序可能在生成草稿后以 101 退出，保留该状态交给执行器处理。
        exit_code = response.headers.get("X-Bactabolize-Exit-Code")
        content_type = (
            response.headers.get("Content-Type", "").partition(";")[0].strip().lower()
        )
        if content_type != "application/gzip" or exit_code not in ("0", "101"):
            raise BactabolizeError(
                "INVALID_RESPONSE",
                "Bactabolize 返回的压缩文件响应异常",
                status_code=response.status_code,
            )

        output_dir.mkdir(parents=True, exist_ok=True)
        archive_path = output_dir / "draft_model.json.gz"

        # 每次下载独占一个同目录的 .part 文件，避免并发写入和清理互相影响。
        fd, temporary = tempfile.mkstemp(
            dir=output_dir, prefix=archive_path.name + ".", suffix=".part"
        )
        part_path = Path(temporary)
        try:
            with os.fdopen(fd, "wb") as file:
                async for chunk in response.aiter_raw(chunk_size=1024 * 1024):
                    await asyncio.to_thread(file.write, chunk)

            size = part_path.stat().st_size
            length = response.headers.get("Content-Length")
            if size == 0 or (length is not None and length != str(size)):
                raise BactabolizeError(
                    "INCOMPLETE_DOWNLOAD",
                    "压缩文件下载不完整",
                    status_code=response.status_code,
                )

            # Windows 下需要先关闭文件才能重命名。
            part_path.replace(archive_path)
        finally:
            part_path.unlink(missing_ok=True)

        return BactabolizeBuildResult(
            archive_path=archive_path, exit_code=int(exit_code)
        )

    async def build(
        self,
        server_id: str,
        *,
        reference_model_file: Path,
        reference_genome_file: Path,
        target_genome_file: Path,
        output_dir: Path,
        parameters: dict | None = None,
    ) -> BactabolizeBuildResult:
        """提交一次构建，将压缩包保存到执行器为本次任务分配的目录。"""

        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 配置 HTTP 请求超时时间
        timeout = httpx.Timeout(
            self._settings.bactabolize_request_timeout_seconds,
            read=self._settings.bactabolize_job_timeout_seconds + 300,
        )

        # 3. 构建普通表单数据
        data = {}
        if parameters is not None:
            data["parameters"] = json.dumps(parameters, allow_nan=False)

        # 4. 打开三个输入文件
        with (
            reference_model_file.open("rb") as model,
            reference_genome_file.open("rb") as reference,
            target_genome_file.open("rb") as target,
        ):
            files = {
                "reference_model_file": (
                    "reference_model.json",
                    model,
                    "application/json",
                ),
                "reference_genome_file": (
                    "reference.gbff",
                    reference,
                    "application/octet-stream",
                ),
                "target_genome_file": (
                    "target.gbff",
                    target,
                    "application/octet-stream",
                ),
            }

            # 5. 在同一次请求中检查响应并下载文件。
            try:
                async with self._client.stream(
                    "POST",
                    f"{base_url}/v1/build",
                    files=files,
                    data=data,
                    timeout=timeout,
                ) as response:
                    await self._check_build_response(response)
                    return await self._download_archive(response, output_dir)

            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout) as exc:
                raise BactabolizeError(
                    "REQUEST_NOT_SENT",
                    f"未能向 {server_id} 发送构建请求",
                ) from exc
            except httpx.RequestError as exc:
                # 请求发出后连接中断时，服务端可能仍在计算，不能自动重试。
                raise BactabolizeError(
                    "RESULT_UNKNOWN",
                    f"{server_id} 通信异常，无法确认构建结果",
                ) from exc


if __name__ == "__main__":
    from src.common.runtime.event_loop import run_async
    from src.infra.http.http_client import create_http_client

    async def main():
        # 1. 获取所有服务实例编号
        settings = get_settings()
        server_ids = list(settings.bactabolize_servers)

        # 2. 创建 HTTP 客户端
        async with create_http_client() as client:
            # 3. 创建 Gateway
            gateway = BactabolizeGateway(client=client)

            # 4. 创建健康检查协程
            tasks = [gateway.health(server_id) for server_id in server_ids]

            # 5. 并发执行健康检查
            statuses = await asyncio.gather(*tasks)

            # 6. 将实例编号与状态对应起来
            results = dict(zip(server_ids, statuses))

            print(results)

    run_async(main())
