from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.routes import get_market_data_service
from data.cache import ParquetOHLCVCache
from data.provider import DataProvider, MarketDataService
from main import create_app


def make_synthetic_ohlcv(
    n_bars: int = 200,
    start: str = "2023-01-02",
    seed: int = 42,
) -> pd.DataFrame:
    """Create a deterministic oscillating + trending synthetic OHLCV series."""
    dates = pd.bdate_range(start=start, periods=n_bars)
    t = np.arange(n_bars, dtype="float64")
    # Smooth trend + strong multi-cycle wave so both MA crossover and RSI fire multiple trades
    close = 100.0 + 0.15 * t + 18.0 * np.sin(2.0 * np.pi * t / 35.0) + 5.0 * np.cos(2.0 * np.pi * t / 11.0)
    open_p = np.empty_like(close)
    open_p[0] = close[0]
    open_p[1:] = close[:-1] * 1.001
    high = np.maximum(open_p, close) * 1.012
    low = np.minimum(open_p, close) * 0.988
    rng = np.random.default_rng(seed)
    volume = rng.integers(500_000, 5_000_000, size=n_bars).astype("float64")

    return pd.DataFrame(
        {"open": open_p, "high": high, "low": low, "close": close, "volume": volume},
        index=dates,
    )


class MockDataProvider(DataProvider):
    """Deterministic in-memory provider for offline unit & API testing."""

    name = "mock"

    def __init__(self, df: pd.DataFrame) -> None:
        self._df = df
        self.call_count = 0

    def fetch_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> pd.DataFrame:
        self.call_count += 1
        start_ts = pd.Timestamp(start_date)
        end_ts = pd.Timestamp(end_date)
        return self._df.loc[(self._df.index >= start_ts) & (self._df.index <= end_ts)].copy()


@pytest.fixture
def synthetic_df() -> pd.DataFrame:
    return make_synthetic_ohlcv(n_bars=220, start="2023-01-02")


@pytest.fixture
def api_client(tmp_path, synthetic_df: pd.DataFrame) -> TestClient:
    app = create_app()
    mock_provider = MockDataProvider(synthetic_df)
    cache = ParquetOHLCVCache(cache_dir=tmp_path / "cache", ttl_hours=24)
    service = MarketDataService(provider=mock_provider, cache=cache)
    app.dependency_overrides[get_market_data_service] = lambda: service
    return TestClient(app)
