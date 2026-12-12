from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd


class ParquetOHLCVCache:
    """Local Parquet cache for historical OHLCV bars with date-range coverage metadata."""

    def __init__(self, cache_dir: Path, ttl_hours: int = 12) -> None:
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.ttl = timedelta(hours=ttl_hours)

    @staticmethod
    def _sanitize_key(value: str) -> str:
        return re.sub(r"[^A-Za-z0-9._-]", "_", value.upper().strip())

    def _paths(self, provider: str, symbol: str, interval: str) -> tuple[Path, Path]:
        base = f"{provider.lower()}_{self._sanitize_key(symbol)}_{interval.lower()}"
        return self.cache_dir / f"{base}.parquet", self.cache_dir / f"{base}.meta.json"

    def get(
        self,
        provider: str,
        symbol: str,
        interval: str,
        start_date: date,
        end_date: date,
    ) -> pd.DataFrame | None:
        parquet_path, meta_path = self._paths(provider, symbol, interval)
        if not parquet_path.exists() or not meta_path.exists():
            return None

        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            covered_start = date.fromisoformat(meta["covered_start"])
            covered_end = date.fromisoformat(meta["covered_end"])
            updated_at = datetime.fromisoformat(meta["updated_at"])
        except Exception:
            return None

        if covered_start > start_date or covered_end < end_date:
            return None

        # Refresh recent windows once TTL expires
        today = datetime.now(timezone.utc).date()
        if end_date >= today - timedelta(days=3):
            if datetime.now(timezone.utc) - updated_at > self.ttl:
                return None

        try:
            df = pd.read_parquet(parquet_path)
            if not isinstance(df.index, pd.DatetimeIndex):
                df.index = pd.to_datetime(df.index)
            sliced = self._slice_range(df, start_date, end_date)
            return sliced if not sliced.empty else None
        except Exception:
            return None

    def put(
        self,
        provider: str,
        symbol: str,
        interval: str,
        start_date: date,
        end_date: date,
        df: pd.DataFrame,
    ) -> None:
        if df.empty:
            return

        parquet_path, meta_path = self._paths(provider, symbol, interval)

        merged_df = df.copy()
        new_start = start_date
        new_end = end_date

        if parquet_path.exists() and meta_path.exists():
            try:
                existing_df = pd.read_parquet(parquet_path)
                if not isinstance(existing_df.index, pd.DatetimeIndex):
                    existing_df.index = pd.to_datetime(existing_df.index)
                merged_df = pd.concat([existing_df, df])
                merged_df = merged_df[~merged_df.index.duplicated(keep="last")].sort_index()

                old_meta = json.loads(meta_path.read_text(encoding="utf-8"))
                old_start = date.fromisoformat(old_meta["covered_start"])
                old_end = date.fromisoformat(old_meta["covered_end"])
                # Expand coverage only when ranges overlap or touch
                if not (end_date < old_start - timedelta(days=5) or start_date > old_end + timedelta(days=5)):
                    new_start = min(old_start, start_date)
                    new_end = max(old_end, end_date)
            except Exception:
                merged_df = df.copy()

        tmp_parquet = parquet_path.with_suffix(".parquet.tmp")
        merged_df.to_parquet(tmp_parquet, engine="pyarrow")
        tmp_parquet.replace(parquet_path)

        meta_payload = {
            "provider": provider.lower(),
            "symbol": symbol.upper(),
            "interval": interval,
            "covered_start": new_start.isoformat(),
            "covered_end": new_end.isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "rows": int(len(merged_df)),
        }
        meta_path.write_text(json.dumps(meta_payload, indent=2), encoding="utf-8")

    @staticmethod
    def _slice_range(df: pd.DataFrame, start_date: date, end_date: date) -> pd.DataFrame:
        start_ts = pd.Timestamp(start_date.year, start_date.month, start_date.day)
        end_ts = pd.Timestamp(end_date.year, end_date.month, end_date.day, 23, 59, 59, 999999)
        return df.loc[(df.index >= start_ts) & (df.index <= end_ts)].copy()
