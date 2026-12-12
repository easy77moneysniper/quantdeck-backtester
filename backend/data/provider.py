from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, timedelta

import pandas as pd
import yfinance as yf

from config import settings
from data.cache import ParquetOHLCVCache
from data.validator import OHLCVValidator


class DataProviderError(RuntimeError):
    """Raised when market data cannot be fetched from the configured provider."""


class SymbolNotFoundError(DataProviderError):
    """Raised when a ticker symbol returns no market data for the requested window."""


class DataProvider(ABC):
    """Abstract interface for historical market data providers."""

    name: str = "base"

    @abstractmethod
    def fetch_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> pd.DataFrame:
        """Fetch split- and dividend-adjusted OHLCV bars indexed by timestamp."""


class YFinanceProvider(DataProvider):
    """Zero-key Yahoo Finance data provider using split/dividend adjusted prices."""

    name: str = "yfinance"

    def fetch_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> pd.DataFrame:
        clean_symbol = symbol.strip().upper()
        if not clean_symbol:
            raise SymbolNotFoundError("Ticker symbol cannot be empty.")

        # yfinance treats `end` as exclusive; add 1 day so end_date is inclusive
        exclusive_end = end_date + timedelta(days=1)

        try:
            ticker = yf.Ticker(clean_symbol)
            df = ticker.history(
                start=start_date.isoformat(),
                end=exclusive_end.isoformat(),
                interval=interval,
                auto_adjust=True,
                actions=False,
            )
        except Exception as exc:
            raise DataProviderError(f"Failed to fetch data for '{clean_symbol}' from Yahoo Finance: {exc}") from exc

        if df is None or df.empty:
            raise SymbolNotFoundError(
                f"No historical OHLCV data returned for symbol '{clean_symbol}' between {start_date} and {end_date}."
            )

        return df


class AlpacaProvider(DataProvider):
    """Alpaca Market Data v2 provider (paper/sandbox compatible)."""

    name: str = "alpaca"

    def __init__(self, api_key: str, api_secret: str, base_url: str) -> None:
        self.api_key = api_key
        self.api_secret = api_secret
        self.base_url = base_url

    def fetch_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> pd.DataFrame:
        if not self.api_key or not self.api_secret:
            raise DataProviderError(
                "Alpaca provider requires ALPACA_API_KEY and ALPACA_API_SECRET in .env (paper/sandbox recommended)."
            )
        import httpx

        tf_map = {"1d": "1Day", "1wk": "1Week", "1h": "1Hour"}
        alpaca_tf = tf_map.get(interval, "1Day")
        clean_symbol = symbol.strip().upper()
        url = f"https://data.alpaca.markets/v2/stocks/{clean_symbol}/bars"
        headers = {
            "APCA-API-KEY-ID": self.api_key,
            "APCA-API-SECRET-KEY": self.api_secret,
        }
        params = {
            "start": f"{start_date.isoformat()}T00:00:00Z",
            "end": f"{end_date.isoformat()}T23:59:59Z",
            "timeframe": alpaca_tf,
            "adjustment": "all",
            "limit": 10000,
        }
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.get(url, headers=headers, params=params)
            if resp.status_code >= 400:
                raise DataProviderError(f"Alpaca Data API error ({resp.status_code}): {resp.text}")
            bars = resp.json().get("bars") or []
        except httpx.HTTPError as exc:
            raise DataProviderError(f"Failed to fetch Alpaca bars for '{clean_symbol}': {exc}") from exc

        if not bars:
            raise SymbolNotFoundError(
                f"No Alpaca OHLCV bars returned for '{clean_symbol}' between {start_date} and {end_date}."
            )

        frame = pd.DataFrame(bars).rename(
            columns={"t": "timestamp", "o": "open", "h": "high", "l": "low", "c": "close", "v": "volume"}
        )
        frame["timestamp"] = pd.to_datetime(frame["timestamp"], utc=True)
        return frame.set_index("timestamp")[["open", "high", "low", "close", "volume"]]


class PolygonProvider(DataProvider):
    """Scaffold for Polygon.io Market Data provider."""

    name: str = "polygon"

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key

    def fetch_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> pd.DataFrame:
        if not self.api_key:
            raise DataProviderError("Polygon provider requires POLYGON_API_KEY in .env.")
        raise NotImplementedError("PolygonProvider HTTP client is stubbed for future extension.")


def create_data_provider(provider_name: str | None = None) -> DataProvider:
    selected = (provider_name or settings.data_provider).strip().lower()
    if selected == "yfinance":
        return YFinanceProvider()
    if selected == "alpaca":
        return AlpacaProvider(
            api_key=settings.alpaca_api_key,
            api_secret=settings.alpaca_api_secret,
            base_url=settings.alpaca_base_url,
        )
    if selected == "polygon":
        return PolygonProvider(api_key=settings.polygon_api_key)
    raise DataProviderError(f"Unsupported data provider: '{selected}'. Expected one of: yfinance, alpaca, polygon.")


@dataclass
class MarketDataBundle:
    df: pd.DataFrame
    cache_hit: bool
    warnings: list[str]
    provider_name: str


class MarketDataService:
    """Coordinates provider fetching, OHLCV validation, and local Parquet caching."""

    def __init__(
        self,
        provider: DataProvider | None = None,
        cache: ParquetOHLCVCache | None = None,
    ) -> None:
        self.provider = provider or create_data_provider()
        self.cache = cache or ParquetOHLCVCache(
            cache_dir=settings.resolved_cache_dir,
            ttl_hours=settings.cache_ttl_hours,
        )

    def get_ohlcv(
        self,
        symbol: str,
        start_date: date,
        end_date: date,
        interval: str = "1d",
    ) -> MarketDataBundle:
        clean_symbol = symbol.strip().upper()
        cached_df = self.cache.get(
            provider=self.provider.name,
            symbol=clean_symbol,
            interval=interval,
            start_date=start_date,
            end_date=end_date,
        )

        if cached_df is not None:
            validation = OHLCVValidator.validate(cached_df, interval=interval)
            return MarketDataBundle(
                df=validation.df,
                cache_hit=True,
                warnings=validation.warnings,
                provider_name=self.provider.name,
            )

        raw_df = self.provider.fetch_ohlcv(
            symbol=clean_symbol,
            start_date=start_date,
            end_date=end_date,
            interval=interval,
        )
        validation = OHLCVValidator.validate(raw_df, interval=interval)

        # Persist validated bars into local Parquet cache
        self.cache.put(
            provider=self.provider.name,
            symbol=clean_symbol,
            interval=interval,
            start_date=start_date,
            end_date=end_date,
            df=validation.df,
        )

        # Slice cleanly to requested bounds
        sliced = ParquetOHLCVCache._slice_range(validation.df, start_date, end_date)
        if sliced.empty:
            raise SymbolNotFoundError(
                f"No validated OHLCV bars found for '{clean_symbol}' within {start_date} to {end_date}."
            )

        return MarketDataBundle(
            df=sliced,
            cache_hit=False,
            warnings=validation.warnings,
            provider_name=self.provider.name,
        )
