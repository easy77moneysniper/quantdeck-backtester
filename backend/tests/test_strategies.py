from __future__ import annotations

import pandas as pd
import pytest

from engine.strategies import (
    DualMovingAverageStrategy,
    RSIMeanReversionStrategy,
    get_strategy,
    list_strategies,
)


def test_strategy_registry_contains_builtin_strategies() -> None:
    ids = {s.id for s in list_strategies()}
    assert "dual_ma_crossover" in ids
    assert "rsi_mean_reversion" in ids

    with pytest.raises(KeyError):
        get_strategy("nonexistent_strategy")


def test_dual_ma_parameter_validation_and_signals(synthetic_df: pd.DataFrame) -> None:
    strat = DualMovingAverageStrategy()

    with pytest.raises(ValueError, match="fast_window"):
        strat.validate_parameters({"fast_window": 50, "slow_window": 50, "ma_type": "EMA"})

    with pytest.raises(ValueError, match="ma_type"):
        strat.validate_parameters({"fast_window": 10, "slow_window": 30, "ma_type": "WMA"})

    res = strat.generate_signals(synthetic_df, {"fast_window": 10, "slow_window": 30, "ma_type": "SMA"})
    assert len(res.target_positions) == len(synthetic_df)
    # During warmup (first 29 bars), slow MA is NaN so target position must be 0
    assert (res.target_positions.iloc[:29] == 0).all()
    assert res.target_positions.isin([0, 1]).all()
    assert len(res.indicators) == 2
    assert all(ind.pane == "price" for ind in res.indicators)


def test_rsi_mean_reversion_validation_and_hysteresis(synthetic_df: pd.DataFrame) -> None:
    strat = RSIMeanReversionStrategy()

    with pytest.raises(ValueError, match="overbought"):
        strat.validate_parameters({"rsi_period": 14, "oversold": 45, "overbought": 45})

    with pytest.raises(ValueError, match="oversold"):
        strat.validate_parameters({"rsi_period": 14, "oversold": 60, "overbought": 70})

    res = strat.generate_signals(synthetic_df, {"rsi_period": 14, "oversold": 35, "overbought": 65})
    assert len(res.target_positions) == len(synthetic_df)
    assert res.target_positions.isin([0, 1]).all()
    assert len(res.indicators) == 1
    assert res.indicators[0].pane == "oscillator"
    assert len(res.indicators[0].reference_lines) == 2

    # Ensure RSI stays bounded in [0, 100]
    rsi_valid = res.indicators[0].series.dropna()
    assert (rsi_valid >= 0.0).all() and (rsi_valid <= 100.0).all()
