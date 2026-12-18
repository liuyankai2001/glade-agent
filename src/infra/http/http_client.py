import httpx

from src.common.config.settings import get_settings


def create_http_client() -> httpx.AsyncClient:
    """创建异步 HTTP 客户端"""

    settings = get_settings()

    # 创建连接池配置
    limits = httpx.Limits(
        max_connections=settings.http_max_connections,
        max_keepalive_connections=settings.http_max_keepalive_connections,
        keepalive_expiry=settings.http_keepalive_expiry_seconds,
    )

    # 创建异步 HTTP 客户端
    return httpx.AsyncClient(
        limits=limits,
        trust_env=False,
    )

if __name__ == "__main__":
    from src.common.config.settings import get_settings
    from src.common.runtime.event_loop import run_async

    async def main():
        settings = get_settings()
        url = settings.bactabolize_servers["bact-01"] + "/health"

        async with create_http_client() as client:
            print("客户端是否关闭：", client.is_closed)

            response = await client.get(
                url,
                timeout=settings.bactabolize_request_timeout_seconds
            )

            print("响应状态码：", response.status_code)
            print("响应内容：", response.json())

        print("客户端是否关闭：", client.is_closed)

    run_async(main())