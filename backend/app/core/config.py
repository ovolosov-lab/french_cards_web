from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    DEBUG: bool = False
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 10080
    DATABASE_URL: str = "sqlite+aiosqlite:///../data/db/french_cards.db"
    AUDIO_DIR: str = "../data/audio"
    ADMIN_LOGIN: str
    ADMIN_PASSWORD: str
    ACCESS_COOKIE_NAME: str = "access_token"
    AUTH_COOKIE_SECURE: bool = True
    COOKIE_SECURE: bool | None = None

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    @property
    def database_url(self) -> str:
        prefix = "sqlite+aiosqlite:///"
        if self.DATABASE_URL.startswith(prefix):
            sqlite_path = self.DATABASE_URL[len(prefix) :]
            if sqlite_path.startswith("../") or sqlite_path.startswith("./"):
                resolved = (BACKEND_DIR / sqlite_path).resolve().as_posix()
                return f"{prefix}{resolved}"
        return self.DATABASE_URL

    @property
    def auth_cookie_secure(self) -> bool:
        configured_secure = self.AUTH_COOKIE_SECURE
        if self.COOKIE_SECURE is not None:
            configured_secure = self.COOKIE_SECURE
        return bool(configured_secure and not self.DEBUG)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
