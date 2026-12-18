
from typing import Any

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
        response = await self._client.get(
            f"{base_url}/health",
            timeout=self._timeout
        )

        # 3. 检查 HTTP 响应状态码
        if response.status_code!=200:
            raise HttpxError

        # 4. 将 JSON 响应转换成 Python 字典
        return response.json()
