
from typing import Any
import json
from pathlib import Path
from urllib.parse import quote

import httpx

from src.app.erros.http_erros import HttpxError
from src.common.config.settings import get_settings


class BactabolizeGateway:

    def __init__(self, client: httpx.AsyncClient):
        self._settings = get_settings()

        self._client = client
        self._servers = self._settings.bactabolize_servers
        self._timeout = self._settings.bactabolize_request_timeout_seconds


    async def health(self, server_id: str) -> dict[str, Any]:
        """查询指定 Bactabolize 实例的健康状态"""

        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 发送 HTTP GET 请求
        try:
            response = await self._client.get(
                f"{base_url}/health",
                timeout=self._timeout
            )
        except Exception:
            raise HttpxError

        # 3. 检查 HTTP 响应状态码
        if response.status_code!=200:
            raise HttpxError

        # 4. 将 JSON 响应转换成 Python 字典
        return response.json()

    async def submit_job(
            self,
            server_id: str,
            *,
            reference_model_file: Path,
            reference_genome_file: Path,
            target_genome_file: Path,
            parameters: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """向指定 Bactabolize 实例提交构建任务"""
        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 构建普通表单数据
        data = {
            "parameters": json.dumps(
                parameters or {},
                allow_nan=False
            )
        }

        # 3. 打开文件
        with (
            reference_model_file.open("rb") as model,
            reference_genome_file.open("rb") as reference,
            target_genome_file.open("rb") as target,
        ):
            files = {
                "reference_model_file": (
                    "reference_model.json",
                    model,
                    "application/octet-stream"
                ),
                "reference_genome_file": (
                    "reference.gbff",
                    reference,
                    "application/octet-stream"
                ),
                "target_genome_file": (
                    "target.gbff",
                    target,
                    "application/octet-stream"
                )
            }
            try:
                response = await self._client.post(
                    f"{base_url}/v1/jobs",
                    files=files,
                    data=data,
                    timeout=self._timeout
                )
            except httpx.RequestError as exc:
                raise HttpxError(f"{server_id} 提交结果未确认") from exc

        # 5. 检查响应状态码
        if response.status_code != 202:
            raise HttpxError(
                f"{server_id} 提交任务失败，HTTP {response.status_code}"
            )

        # 6. 返回任务信息
        return response.json()

    async def get_job(
            self,
            server_id: str,
            job_id: str
    ) -> dict[str, Any]:
        """查询指定实例上的任务状态"""
        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")
        # 2. 发送 HTTP GET 请求
        try:
            response = await self._client.get(
                f"{base_url}/v1/jobs/{job_id}",
                timeout=self._timeout
            )
        except httpx.RequestError as exc:
            raise HttpxError(
                f"{server_id} 查询任务 {job_id} 时请求失败"
            ) from exc

        # 3. 检查任务是否存在
        if response.status_code == 404:
            raise HttpxError(
                f"{server_id} 上找不到任务 {job_id}"
            )

        # 4. 检查其他 HTTP 错误
        if response.status_code != 200:
            raise HttpxError(
                f"{server_id} 查询任务失败，HTTP {response.status_code}"
            )

        # 5. 返回任务信息
        return response.json()

    async def cancel_job(
            self,
            server_id: str,
            job_id: str,
    ) -> dict[str, Any]:
        """向指定实例请求取消任务，返回任务当前状态"""
        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 发送 HTTP POST 请求
        try:
            response = await self._client.post(
                f"{base_url}/v1/jobs/{job_id}/cancel",
                timeout=self._timeout,
            )
        except httpx.RequestError as exc:
            raise HttpxError(
                f"{server_id} 上任务 {job_id} 的取消结果未确认"
            ) from exc

        # 3. 检查任务是否存在
        if response.status_code == 404:
            raise HttpxError(
                f"{server_id} 上找不到任务 {job_id}"
            )

        # 4. 检查其他 HTTP 错误
        if response.status_code != 200:
            raise HttpxError(
                f"{server_id} 取消任务 {job_id} 失败，HTTP {response.status_code}"
            )

        # 5. 返回任务当前状态
        return response.json()

    async def get_results(
            self,
            server_id: str,
            job_id: str,
    ) -> dict[str, Any]:
        """获取已结束任务的结果清单"""

        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 发送 HTTP GET 请求
        try:
            response = await self._client.get(
                f"{base_url}/v1/jobs/{job_id}/results",
                timeout=self._timeout,
            )
        except httpx.RequestError as exc:
            raise HttpxError(
                f"{server_id} 查询任务 {job_id} 的结果时请求失败"
            ) from exc

        # 3. 检查任务是否存在
        if response.status_code == 404:
            raise HttpxError(
                f"{server_id} 上找不到任务 {job_id}"
            )

        # 4. 检查任务是否已经结束
        if response.status_code == 409:
            raise HttpxError(
                f"任务 {job_id} 尚未结束，暂时无法获取结果"
            )

        # 5. 检查其他 HTTP 错误
        if response.status_code != 200:
            raise HttpxError(
                f"{server_id} 获取任务 {job_id} 的结果失败，HTTP {response.status_code}"
            )

        # 6. 返回结果清单
        return response.json()

    async def download_artifact(
            self,
            server_id: str,
            job_id: str,
            artifact_path: str,
    ) -> bytes:
        """下载任务结果清单中的单个文件"""

        # 1. 获取服务地址
        base_url = self._servers[server_id].rstrip("/")

        # 2. 对文件路径进行 URL 编码
        encoded_path = quote(artifact_path, safe="/")

        # 3. 拼接完整请求地址
        url = f"{base_url}/v1/jobs/{job_id}/artifacts/{encoded_path}"

        # 4. 发送 HTTP GET 请求
        try:
            response = await self._client.get(
                url,
                timeout=self._timeout
            )
        except httpx.RequestError as exc:
            raise HttpxError(
                f"{server_id} 下载任务 {job_id} 的文件 {artifact_path} 时请求失败"
            ) from exc

        # 5. 检查任务或文件是否存在
        if response.status_code == 404:
            raise HttpxError(
                f"{server_id} 上找不到任务 {job_id} 或文件 {artifact_path}"
            )

        # 6. 检查任务状态和文件完整性
        if response.status_code == 409:
            raise HttpxError(
                f"任务 {job_id} 尚未结束或文件 {artifact_path} 校验失败"
            )

        # 7. 检查其他 HTTP 错误
        if response.status_code != 200:
            raise HttpxError(
                f"下载 {artifact_path} 失败，HTTP {response.status_code}"
            )

        # 8. 返回文件二进制内容
        return response.content