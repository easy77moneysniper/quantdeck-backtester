from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from engine.metrics import (
    TradeRecord,
    compute_annualized_volatility_pct,
    compute_cagr_pct,
    compute_drawdown_series,
    compute_max_drawdown_pct,
    compute_performance_metrics,
    compute_sharpe_ratio,
    compute_sortino_ratio,
    compute_total_return_pct,
    compute_trade_stats,
)


def test_max_drawdown_exact_known_curve() -> None:
    # Peak at 120 -> trough at 90 => -25.0% drawdown; later peak 150 -> trough 120 => -20.0%
    dates = pd.bdate_range("2024-01-01", periods=7)
    equity = pd.Series([100.0, 120.0, 108.0, 90.0, 150.0, 120.0, 140.0], index=dates)

    dd_series = compute_drawdown_series(equity)
    max_dd = compute_max_drawdown_pct(equity)

    assert max_dd == pytest.approx(-25.0, abs=1e-9)
    assert dd_series.iloc[0] == pytest.approx(0.0, abs=1e-9)
    assert dd_series.iloc[1] == pytest.approx(0.0, abs=1e-9)
    assert dd_series.iloc[3] == pytest.approx(-25.0, abs=1e-9)
    assert dd_series.iloc[5] == pytest.approx(-20.0, abs=1e-9)


def test_sharpe_and_sortino_analytical_formula() -> None:
    # Known periodic returns sequence
    returns = pd.Series([0.02, -0.01, 0.03, -0.02, 0.01, 0.02, -0.005, 0.015])
    rf = 0.04
    ppy = 252.0
    rf_period = rf / ppy
    excess = returns - rf_period

    expected_sharpe = (excess.mean() / excess.std(ddof=1)) * math.sqrt(ppy)
    downside = np.minimum(0.0, excess.to_numpy())
    expected_sortino = (excess.mean() / math.sqrt(np.mean(downside**2))) * math.sqrt(ppy)
    expected_vol_pct = returns.std(ddof=1) * math.sqrt(ppy) * 100.0

    assert compute_sharpe_ratio(returns, risk_free_rate=rf, periods_per_year=ppy) == pytest.approx(
        expected_sharpe, rel=1e-9
    )
    assert compute_sortino_ratio(returns, risk_free_rate=rf, periods_per_year=ppy) == pytest.approx(
        expected_sortino, rel=1e-9
    )
    assert compute_annualized_volatility_pct(returns, periods_per_year=ppy) == pytest.approx(
        expected_vol_pct, rel=1e-9
    )


def test_sharpe_and_volatility_zero_for_flat_equity() -> None:
    dates = pd.bdate_range("2024-01-01", periods=20)
    flat_equity = pd.Series([100_000.0] * 20, index=dates)
    metrics = compute_performance_metrics(flat_equity, [], initial_capital=100_000.0, risk_free_rate=0.04)

    assert metrics.total_return_pct == pytest.approx(0.0, abs=1e-9)
    assert metrics.annualized_volatility_pct == pytest.approx(0.0, abs=1e-9)
    assert metrics.sharpe_ratio == pytest.approx(0.0, abs=1e-9)
    assert metrics.sortino_ratio == pytest.approx(0.0, abs=1e-9)
    assert metrics.max_drawdown_pct == pytest.approx(0.0, abs=1e-9)


def test_total_return_and_cagr_exact_two_year_doubling() -> None:
    # Over exactly 2 calendar years (730.5 days), 100k -> 144k => 44% total return, ~20% CAGR
    start = pd.Timestamp("2022-01-01")
    end = pd.Timestamp("2024-01-01")  # 730 days
    equity = pd.Series([100_000.0, 120_000.0, 144_000.0], index=pd.DatetimeIndex([start, pd.Timestamp("2023-01-01"), end]))

    total_ret = compute_total_return_pct(100_000.0, 144_000.0)
    cagr = compute_cagr_pct(equity, 100_000.0)
    expected_years = 730.0 / 365.25
    expected_cagr = ((1.44 ** (1.0 / expected_years)) - 1.0) * 100.0

    assert total_ret == pytest.approx(44.0, abs=1e-9)
    assert cagr == pytest.approx(expected_cagr, rel=1e-9)


def test_trade_stats_win_rate_and_profit_factor() -> None:
    trades = [
        TradeRecord(1, "2024-01-02", "2024-01-10", "LONG", 100, 110, 100, 5, 5, 1000.0, 10.0, 6, "CLOSED"),
        TradeRecord(2, "2024-01-12", "2024-01-20", "LONG", 110, 105, 100, 5, 5, -500.0, -4.5, 6, "CLOSED"),
        TradeRecord(3, "2024-01-22", "2024-01-30", "LONG", 105, 125, 100, 5, 5, 2000.0, 19.0, 6, "CLOSED"),
        TradeRecord(4, "2024-02-01", "2024-02-05", "LONG", 125, 120, 100, 5, 5, -500.0, -4.0, 3, "CLOSED"),
        # Open trade should not pollute closed win rate / profit factor
        TradeRecord(5, "2024-02-06", "2024-02-10", "LONG", 120, 130, 100, 5, 0, 995.0, 8.3, 4, "OPEN"),
    ]

    win_rate, profit_factor, total_closed, open_count = compute_trade_stats(trades)
    assert total_closed == 4
    assert open_count == 1
    assert win_rate == pytest.approx(50.0, abs=1e-9)
    # Gross profit = 3000, gross loss = 1000 => profit factor = 3.0
    assert profit_factor == pytest.approx(3.0, abs=1e-9)
