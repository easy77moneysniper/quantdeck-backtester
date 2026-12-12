from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
import pytest

from engine.backtester import VectorizedBacktester
from engine.strategies import DualMovingAverageStrategy, RSIMeanReversionStrategy
from engine.strategies.base import BaseStrategy, StrategyResult


class SingleImpulseStrategy(BaseStrategy):
    """Test-only strategy that triggers target_pos=1 on bar `buy_signal_bar` and 0 on `sell_signal_bar`."""

    id = "single_impulse"
    name = "Single Impulse"
    description = "Deterministic signal timing verification strategy."
    category = "Test"
    parameters = []

    def __init__(self, buy_signal_bar: int, sell_signal_bar: int) -> None:
        self.buy_signal_bar = buy_signal_bar
        self.sell_signal_bar = sell_signal_bar

    def generate_signals(self, df: pd.DataFrame, params: dict[str, Any]) -> StrategyResult:
        pos = np.zeros(len(df), dtype="int64")
        pos[self.buy_signal_bar : self.sell_signal_bar] = 1
        return StrategyResult(target_positions=pd.Series(pos, index=df.index))


def test_signal_on_bar_t_executes_at_bar_t_plus_1_open_and_accounts_friction() -> None:
    dates = pd.bdate_range("2024-01-01", periods=6)
    df = pd.DataFrame(
        {
            "open": [100.0, 102.0, 110.0, 120.0, 130.0, 125.0],
            "high": [103.0, 106.0, 115.0, 125.0, 135.0, 128.0],
            "low": [99.0, 101.0, 108.0, 118.0, 124.0, 120.0],
            "close": [101.0, 105.0, 112.0, 122.0, 128.0, 124.0],
            "volume": [1_000_000.0] * 6,
        },
        index=dates,
    )

    # Signal turns ON at bar 1 (close 105) -> MUST execute at bar 2 open (110.0)
    # Signal turns OFF at bar 3 (close 122) -> MUST execute at bar 4 open (130.0)
    strategy = SingleImpulseStrategy(buy_signal_bar=1, sell_signal_bar=3)
    bt = VectorizedBacktester()
    result = bt.run(
        df=df,
        strategy=strategy,
        initial_capital=10_000.0,
        commission_bps=10.0,  # 0.10%
        slippage_bps=20.0,  # 0.20%
        execution_price="open",
    )

    # Position must be 0 at bars 0 and 1 (no same-bar fill!), 1 at bars 2 and 3, 0 at bars 4 and 5
    assert result.executed_positions.tolist() == [0, 0, 1, 1, 0, 0]
    assert len(result.trades) == 1

    trade = result.trades[0]
    assert trade.entry_date == dates[2].strftime("%Y-%m-%d")
    assert trade.exit_date == dates[4].strftime("%Y-%m-%d")

    expected_buy_fill = 110.0 * (1.0 + 0.002)
    expected_sell_fill = 130.0 * (1.0 - 0.002)
    expected_shares = 10_000.0 / (expected_buy_fill * (1.0 + 0.001))
    expected_exit_proceeds = expected_shares * expected_sell_fill * (1.0 - 0.001)
    expected_pnl = expected_exit_proceeds - 10_000.0

    assert trade.entry_price == pytest.approx(expected_buy_fill, rel=1e-9)
    assert trade.exit_price == pytest.approx(expected_sell_fill, rel=1e-9)
    assert trade.shares == pytest.approx(expected_shares, rel=1e-9)
    assert trade.net_pnl == pytest.approx(expected_pnl, rel=1e-9)

    # Equity at bars 0 and 1 must be untouched initial capital
    assert result.strategy_equity.iloc[0] == pytest.approx(10_000.0, abs=1e-9)
    assert result.strategy_equity.iloc[1] == pytest.approx(10_000.0, abs=1e-9)
    # Equity at bar 2 mark-to-market reflects bar 2 close (112.0), NOT bar 1 close
    assert result.strategy_equity.iloc[2] == pytest.approx(expected_shares * 112.0, rel=1e-9)
    # Equity after exit at bar 4 and bar 5 equals realized cash
    assert result.strategy_equity.iloc[4] == pytest.approx(expected_exit_proceeds, rel=1e-9)
    assert result.strategy_equity.iloc[5] == pytest.approx(expected_exit_proceeds, rel=1e-9)


def test_signal_on_bar_t_executes_at_bar_t_plus_1_close_when_configured() -> None:
    dates = pd.bdate_range("2024-01-01", periods=5)
    df = pd.DataFrame(
        {
            "open": [100.0, 101.0, 102.0, 103.0, 104.0],
            "high": [105.0, 106.0, 107.0, 108.0, 109.0],
            "low": [95.0, 96.0, 97.0, 98.0, 99.0],
            "close": [100.0, 102.0, 104.0, 106.0, 108.0],
            "volume": [100_000.0] * 5,
        },
        index=dates,
    )

    strategy = SingleImpulseStrategy(buy_signal_bar=1, sell_signal_bar=3)
    bt = VectorizedBacktester()
    result = bt.run(
        df=df,
        strategy=strategy,
        initial_capital=10_000.0,
        commission_bps=0.0,
        slippage_bps=0.0,
        execution_price="close",
    )

    assert len(result.trades) == 1
    assert result.trades[0].entry_price == pytest.approx(104.0, abs=1e-9)  # bar 2 close
    assert result.trades[0].exit_price == pytest.approx(108.0, abs=1e-9)  # bar 4 close


@pytest.mark.parametrize(
    "strategy,params",
    [
        (DualMovingAverageStrategy(), {"fast_window": 10, "slow_window": 25, "ma_type": "SMA"}),
        (DualMovingAverageStrategy(), {"fast_window": 10, "slow_window": 25, "ma_type": "EMA"}),
        (RSIMeanReversionStrategy(), {"rsi_period": 14, "oversold": 35, "overbought": 65}),
    ],
)
def test_strict_causality_future_price_perturbation_cannot_alter_past(
    synthetic_df: pd.DataFrame,
    strategy: BaseStrategy,
    params: dict[str, Any],
) -> None:
    """
    Mutating all OHLCV bars strictly after cutoff index T must produce bit-identical
    signals, executed positions, and equity curve up through bar T (zero look-ahead bias).
    """
    cutoff = 120
    perturbed = synthetic_df.copy()
    # Extreme future shock after cutoff bar T
    perturbed.iloc[cutoff + 1 :, perturbed.columns.get_loc("open")] *= 5.0
    perturbed.iloc[cutoff + 1 :, perturbed.columns.get_loc("high")] *= 5.0
    perturbed.iloc[cutoff + 1 :, perturbed.columns.get_loc("low")] *= 0.2
    perturbed.iloc[cutoff + 1 :, perturbed.columns.get_loc("close")] *= 0.25

    bt = VectorizedBacktester()
    res_orig = bt.run(synthetic_df, strategy=strategy, parameters=params, initial_capital=100_000.0)
    res_pert = bt.run(perturbed, strategy=strategy, parameters=params, initial_capital=100_000.0)

    pd.testing.assert_series_equal(
        res_orig.target_positions.iloc[: cutoff + 1],
        res_pert.target_positions.iloc[: cutoff + 1],
    )
    pd.testing.assert_series_equal(
        res_orig.executed_positions.iloc[: cutoff + 1],
        res_pert.executed_positions.iloc[: cutoff + 1],
    )
    pd.testing.assert_series_equal(
        res_orig.strategy_equity.iloc[: cutoff + 1],
        res_pert.strategy_equity.iloc[: cutoff + 1],
    )
