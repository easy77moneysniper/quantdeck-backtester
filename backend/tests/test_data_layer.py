from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from data.cache import ParquetOHLCVCache
from data.provider import MarketDataService
from data.validator import OHLCVValidator
from tests.conftest import MockDataProvider


def test_validator_cleans_nans_duplicates_ordering_and_bounds() -> None:
    dates = pd.DatetimeIndex(
        [
            "2024-01-03",
            "2024-01-01",
            "2024-01-02",
            "2024-01-02",  # duplicate
            "2024-01-04",  # NaN close -> dropped
            "2024-01-05",  # inverted high/low -> repaired
        ]
    )
    raw = pd.DataFrame(
        {
            "Open": [103.0, 100.0, 101.0, 101.5, 104.0, 105.0],
            "High": [105.0, 102.0, 103.0, 104.0, 106.0, 102.0],  # 102 < open 105
            "Low": [102.0, 99.0, 100.0, 100.5, 103.0, 108.0],  # 108 > close 106
            "Close": [104.0, 101.0, 102.0, 103.0, np.nan, 106.0],
            "Volume": [1000.0, np.nan, 500.0, 600.0, 700.0, -50.0],
        },
        index=dates,
    )

    result = OHLCVValidator.validate(raw, interval="1d")
    df = result.df

    assert df.index.is_monotonic_increasing
    assert not df.index.duplicated().any()
    assert len(df) == 4  # 1 duplicate removed, 1 NaN close dropped
    assert result.dropped_rows == 1
    assert (df["high"] >= np.maximum(df["open"], df["close"])).all()
    assert (df["low"] <= np.minimum(df["open"], df["close"])).all()
    assert (df["volume"] >= 0.0).all()
    assert len(result.warnings) >= 3


def test_parquet_cache_avoids_redundant_provider_calls(tmp_path, synthetic_df: pd.DataFrame) -> None:
    provider = MockDataProvider(synthetic_df)
    cache = ParquetOHLCVCache(cache_dir=tmp_path / "parquet_cache", ttl_hours=24)
    service = MarketDataService(provider=provider, cache=cache)

    start = date(2023, 2, 1)
    end = date(2023, 8, 1)

    first = service.get_ohlcv("SPY", start, end, interval="1d")
    assert first.cache_hit is False
    assert provider.call_count == 1
    assert not first.df.empty

    # Second identical request must hit local Parquet cache
    second = service.get_ohlcv("SPY", start, end, interval="1d")
    assert second.cache_hit is True
    assert provider.call_count == 1
    pd.testing.assert_frame_equal(first.df, second.df)

    # Narrower sub-range must also hit the same cached Parquet file
    sub = service.get_ohlcv("SPY", date(2023, 3, 1), date(2023, 6, 1), interval="1d")
    assert sub.cache_hit is True
    assert provider.call_count == 1
