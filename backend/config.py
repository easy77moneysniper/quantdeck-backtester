from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables with paper-safe defaults."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "QuantDeck Backtesting API"
    app_version: str = "1.0.0"

    trading_mode: Literal["paper"] = "paper"
    data_provider: str = "yfinance"

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    cache_dir: str = "./data_cache"
    cache_ttl_hours: int = 12

    # Optional future provider keys (never hardcoded)
    alpaca_api_key: str = ""
    alpaca_api_secret: str = ""
    alpaca_base_url: str = "https://paper-api.alpaca.markets"
    polygon_api_key: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def resolved_cache_dir(self) -> Path:
        path = Path(self.cache_dir)
        if not path.is_absolute():
            path = Path(__file__).resolve().parent / path
        path.mkdir(parents=True, exist_ok=True)
        return path


settings = Settings()
