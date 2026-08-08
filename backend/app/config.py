"""Centralised settings loaded from environment / .env."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / "backend" / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    alphavantage_api_key: str = ""
    finnhub_api_key: str = ""

    telegram_bot_token: str = ""
    telegram_chat_id: str = ""
    desktop_notifications: int = 0

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000

    quote_cache_ttl: int = 900

    # Opening balance of the paper broker, per currency. Cash is never
    # FX-converted anywhere in the app, so each currency funds separately.
    paper_starting_cash_inr: float = 1_000_000
    paper_starting_cash_usd: float = 100_000

    sqlite_path: str = "data/terminal.db"
    duckdb_path: str = "data/analytics.duckdb"
    # Upstream response cache. Deliberately a separate file from sqlite_path:
    # cache churn is high-volume and short-lived, and keeping it out of the
    # records DB avoids write contention with the scheduler's alert evaluation.
    cache_path: str = "data/cache.db"

    @property
    def sqlite_full_path(self) -> Path:
        p = REPO_ROOT / self.sqlite_path
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def cache_full_path(self) -> Path:
        p = REPO_ROOT / self.cache_path
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def duckdb_full_path(self) -> Path:
        p = REPO_ROOT / self.duckdb_path
        p.parent.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
