from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings

ENV_FILE = Path(__file__).resolve().parents[0] / ".env"

class SchedulerSettings(BaseSettings):

    poll_interval_second:int = Field(default=5)

@lru_cache
def get_scheduler_settings():
    return SchedulerSettings()


if __name__ == '__main__':
    print(ENV_FILE)