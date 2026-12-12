from __future__ import annotations

from typing import Any

import pandas as pd

from engine.strategies.base import BaseStrategy, IndicatorOutput, ParameterSpec, StrategyResult


class DualMovingAverageStrategy(BaseStrategy):
    """Long-only Dual Moving Average Crossover supporting SMA and EMA."""

    id = "dual_ma_crossover"
    name = "Dual Moving Average Crossover"
    description = "Trend-following strategy that goes long when the fast moving average crosses above the slow moving average."
    category = "Trend Following"
    parameters = [
        ParameterSpec(
            name="fast_window",
            label="Fast Window",
            type="int",
            min=2,
            max=200,
            step=1,
            default=20,
            description="Lookback bars for the fast moving average.",
        ),
        ParameterSpec(
            name="slow_window",
            label="Slow Window",
            type="int",
            min=5,
            max=400,
            step=1,
            default=50,
            description="Lookback bars for the slow moving average.",
        ),
        ParameterSpec(
            name="ma_type",
            label="MA Type",
            type="select",
            options=["SMA", "EMA"],
            default="EMA",
            description="Simple (SMA) or Exponential (EMA) moving average.",
        ),
    ]

    def _validate_cross_constraints(self, params: dict[str, Any]) -> None:
        if params["fast_window"] >= params["slow_window"]:
            raise ValueError(
                f"fast_window ({params['fast_window']}) must be strictly less than slow_window ({params['slow_window']})."
            )

    def generate_signals(self, df: pd.DataFrame, params: dict[str, Any]) -> StrategyResult:
        p = self.validate_parameters(params)
        fast_w: int = p["fast_window"]
        slow_w: int = p["slow_window"]
        ma_type: str = p["ma_type"]

        close = df["close"].astype("float64")

        if ma_type == "SMA":
            fast_ma = close.rolling(window=fast_w, min_periods=fast_w).mean()
            slow_ma = close.rolling(window=slow_w, min_periods=slow_w).mean()
        else:
            # adjust=False guarantees strictly recursive causal EMA calculation
            fast_ma = close.ewm(span=fast_w, adjust=False, min_periods=fast_w).mean()
            slow_ma = close.ewm(span=slow_w, adjust=False, min_periods=slow_w).mean()

        valid = fast_ma.notna() & slow_ma.notna()
        target_positions = ((fast_ma > slow_ma) & valid).astype("int64")

        indicators = [
            IndicatorOutput(
                id="fast_ma",
                label=f"{ma_type} {fast_w}",
                pane="price",
                color="#38BDF8",
                series=fast_ma,
            ),
            IndicatorOutput(
                id="slow_ma",
                label=f"{ma_type} {slow_w}",
                pane="price",
                color="#F59E0B",
                series=slow_ma,
            ),
        ]

        return StrategyResult(target_positions=target_positions, indicators=indicators)
