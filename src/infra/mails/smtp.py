import asyncio
import smtplib
import ssl
from email.message import EmailMessage

from src.common.config.settings import get_settings


def _send_email(to_address: str, subject: str, body: str) -> None:
    settings = get_settings()

    message = EmailMessage()
    message["From"] = settings.smtp_username
    message["To"] = to_address
    message["Subject"] = subject
    message.set_content(body)

    with smtplib.SMTP_SSL(
        host=settings.smtp_host,
        port=settings.smtp_port,
        timeout=10,
        context=ssl.create_default_context(),
    ) as client:
        client.login(settings.smtp_username, settings.smtp_password)
        client.send_message(message)


async def send_email(to_address: str, subject: str, body: str) -> None:
    await asyncio.to_thread(_send_email, to_address, subject, body)

if __name__ == '__main__':
    import asyncio
    asyncio.run(send_email("283293400@qq.com","验证码测试","你的测试验证码是 123456"))

    print("SMTP 已接受发送请求")