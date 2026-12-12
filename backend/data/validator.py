from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

REQUIRED_COLUMNS = ("open", "high", "low", "close", "volume")


@dataclass
class ValidationResult:
    """Cleaned OHLCV DataFrame along with data quality diagnostics."""

    df: pd.DataFrame
    warnings: list[str] = field(default_factory=list)
    dropped_rows: int = 0


class OHLCVValidator:
    """Validates and normalizes historical OHLCV bars before backtesting."""

    @staticmethod
    def validate(raw_df: pd.DataFrame, interval: str = "1d") -> ValidationResult:
        if raw_df is None or raw_df.empty:
            raise ValueError("OHLCV dataset is empty.")

        df = raw_df.copy()
        warnings: list[str] = []

        # Flatten MultiIndex columns (e.g., newer yfinance outputs)
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [str(col[0]).strip().lower() for col in df.columns]
        else:
            df.columns = [str(col).strip().lower() for col in df.columns]

        # Ensure a DatetimeIndex
        if not isinstance(df.index, pd.DatetimeIndex):
            if "date" in df.columns:
                df = df.set_index("date")
            elif "datetime" in df.columns:
                df = df.set_index("datetime")
            df.index = pd.to_datetime(df.index, errors="coerce")

        # Normalize timezone to tz-naive UTC / calendar date
        if df.index.tz is not None:
            df.index = df.index.tz_convert("UTC").tz_localize(None)

        if interval in ("1d", "1wk"):
            df.index = df.index.normalize()

        # Drop NaT timestamps
        nat_count = int(df.index.isna().sum())
        if nat_count > 0:
            df = df[~df.index.isna()]
            warnings.append(f"Removed {nat_count} row(s) with invalid timestamps.")

        # Sort chronologically & deduplicate timestamps
        if not df.index.is_monotonic_increasing:
            df = df.sort_index()
            warnings.append("Sorted out-of-order timestamps chronologically.")

        dup_count = int(df.index.duplicated(keep="last").sum())
        if dup_count > 0:
            df = df[~df.index.duplicated(keep="last")]
            warnings.append(f"Deduplicated {dup_count} duplicate timestamp(s).")

        # Verify required columns exist (allow missing volume -> fill 0)
        if "volume" not in df.columns:
            df["volume"] = 0.0
            warnings.append("Volume column missing; initialized to 0.")

        missing_cols = [c for c in ("open", "high", "low", "close") if c not in df.columns]
        if missing_cols:
            raise ValueError(f"Missing required OHLC columns: {missing_cols}")

        df = df[list(REQUIRED_COLUMNS)].copy()

        # Coerce all columns to float64
        for col in REQUIRED_COLUMNS:
            df[col] = pd.to_numeric(df[col], errors="coerce").astype("float64")

        initial_len = len(df)

        # Fill missing volume with 0 and clamp negative volume
        if df["volume"].isna().any() or (df["volume"] < 0).any():
            df["volume"] = df["volume"].fillna(0.0).clip(lower=0.0)
            warnings.append("Sanitized missing or negative volume values.")

        # Drop rows with missing or non-positive open/close (cannot safely trade)
        invalid_oc = (
            df["open"].isna()
            | df["close"].isna()
            | (df["open"] <= 0.0)
            | (df["close"] <= 0.0)
            | ~np.isfinite(df["open"])
            | ~np.isfinite(df["close"])
        )
        dropped_rows = int(invalid_oc.sum())
        if dropped_rows > 0:
            df = df[~invalid_oc].copy()
            warnings.append(f"Dropped {dropped_rows} bar(s) with missing or non-positive open/close prices.")

        if df.empty:
            raise ValueError("No valid OHLCV bars remain after integrity validation.")

        # Repair isolated NaN high/low using open/close envelope
        row_max_oc = np.maximum(df["open"].to_numpy(), df["close"].to_numpy())
        row_min_oc = np.minimum(df["open"].to_numpy(), df["close"].to_numpy())

        high_vals = df["high"].to_numpy(copy=True)
        low_vals = df["low"].to_numpy(copy=True)

        bad_high = np.isnan(high_vals) | ~np.isfinite(high_vals) | (high_vals < row_max_oc)
        bad_low = np.isnan(low_vals) | ~np.isfinite(low_vals) | (low_vals > row_min_oc) | (low_vals <= 0.0)

        repaired_count = int((bad_high | bad_low).sum())
        if repaired_count > 0:
            high_vals = np.where(bad_high, row_max_oc, high_vals)
            low_vals = np.where(bad_low, row_min_oc, low_vals)
            df["high"] = high_vals
            df["low"] = low_vals
            warnings.append(f"Repaired OHLC high/low envelope anomalies on {repaired_count} bar(s).")

        df.index.name = "timestamp"
        return ValidationResult(df=df, warnings=warnings, dropped_rows=dropped_rows)
