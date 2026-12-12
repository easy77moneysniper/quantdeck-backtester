from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from engine.strategies.base import BaseStrategy, IndicatorOutput, ParameterSpec, StrategyResult


class RSIMeanReversionStrategy(BaseStrategy):
    """Long-only RSI Mean Reversion using Wilder's smoothed RSI with hysteresis."""

    id = "rsi_mean_reversion"
    name = "RSI Mean Reversion"
    description = "Enters long when Wilder's RSI drops into oversold territory and exits once RSI rebounds into overbought territory."
    category = "Mean Reversion"
    parameters = [
        ParameterSpec(
            name="rsi_period",
            label="RSI Period",
            type="int",
            min=2,
            max=50,
            step=1,
            default=14,
            description="Lookback periods for Wilder's smoothed RSI.",
        ),
        ParameterSpec(
            name="oversold",
            label="Oversold Threshold",
            type="int",
            min=5,
            max=45,
            step=1,
            default=30,
            description="RSI level at or below which a long entry is triggered.",
        ),
        ParameterSpec(
            name="overbought",
            label="Overbought Threshold",
            type="int",
            min=55,
            max=95,
            step=1,
            default=70,
            description="RSI level at or above which an active long position is exited.",
        ),
    ]

    def _validate_cross_constraints(self, params: dict[str, Any]) -> None:
        if params["oversold"] >= params["overbought"]:
            raise ValueError(
                f"oversold ({params['oversold']}) must be strictly less than overbought ({params['overbought']})."
            )

    def generate_signals(self, df: pd.DataFrame, params: dict[str, Any]) -> StrategyResult:
        p = self.validate_parameters(params)
        period: int = p["rsi_period"]
        oversold: int = p["oversold"]
        overbought: int = p["overbought"]

        close = df["close"].astype("float64")
        delta = close.diff()

        gain = delta.clip(lower=0.0)
        loss = (-delta).clip(lower=0.0)

        # Wilder's smoothing (alpha = 1 / period, adjust=False) is strictly causal
        avg_gain = gain.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
        avg_loss = loss.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()

        rs = np.where(avg_loss > 0.0, avg_gain / avg_loss, np.inf)
        rsi_vals = np.where(
            avg_gain.isna() | avg_loss.isna(),
            np.nan,
            np.where(
                (avg_gain == 0.0) & (avg_loss == 0.0),
                50.0,
                100.0 - (100.0 / (1.0 + rs)),
            ),
        )
        rsi = pd.Series(rsi_vals, index=df.index, dtype="float64")

        # Causal state machine via forward-fill hysteresis
        state = pd.Series(np.nan, index=df.index, dtype="float64")
        state.loc[rsi <= oversold] = 1.0
        state.loc[rsi >= overbought] = 0.0
        target_positions = state.ffill().fillna(0.0).astype("int64")

        indicators = [
            IndicatorOutput(
                id="rsi",
                label=f"RSI {period}",
                pane="oscillator",
                color="#38BDF8",
                series=rsi,
                reference_lines=[
                    {"value": float(oversold), "color": "#10B981", "label": f"Oversold ({oversold})"},
                    {"value": float(overbought), "color": "#F43F5E", "label": f"Overbought ({overbought})"},
                ],
            )
        ]

        return StrategyResult(target_positions=target_positions, indicators=indicators)
