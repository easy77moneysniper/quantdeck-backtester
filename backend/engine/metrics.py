from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np
import pandas as pd

PERIODS_PER_YEAR_MAP: dict[str, float] = {
    "1d": 252.0,
    "1wk": 52.0,
    "1h": 252.0 * 6.5,
}


@dataclass
class TradeRecord:
    """Single round-trip or end-of-window open trade executed by the backtester."""

    trade_id: int
    entry_date: str
    exit_date: str
    side: str
    entry_price: float
    exit_price: float
    shares: float
    entry_fee: float
    exit_fee: float
    net_pnl: float
    return_pct: float
    holding_bars: int
    status: str  # "CLOSED" or "OPEN"


@dataclass
class PerformanceMetrics:
    initial_capital: float
    final_equity: float
    net_profit: float
    total_return_pct: float
    cagr_pct: float
    annualized_volatility_pct: float
    sharpe_ratio: float
    sortino_ratio: float
    max_drawdown_pct: float
    win_rate_pct: float
    profit_factor: float | None
    total_trades: int
    open_trades: int


def periods_per_year_for_timeframe(timeframe: str) -> float:
    return PERIODS_PER_YEAR_MAP.get(timeframe, 252.0)


def compute_drawdown_series(equity: pd.Series) -> pd.Series:
    """Compute underwater drawdown percentage series (values <= 0.0)."""
    if equity.empty:
        return pd.Series(dtype="float64")
    running_max = equity.cummax()
    dd = np.where(running_max > 0.0, (equity - running_max) / running_max * 100.0, 0.0)
    return pd.Series(dd, index=equity.index, dtype="float64")


def compute_total_return_pct(initial_capital: float, final_equity: float) -> float:
    if initial_capital <= 0.0:
        return 0.0
    return float((final_equity / initial_capital - 1.0) * 100.0)


def compute_cagr_pct(
    equity: pd.Series,
    initial_capital: float,
    periods_per_year: float = 252.0,
) -> float:
    if equity.empty or initial_capital <= 0.0:
        return 0.0
    final_equity = float(equity.iloc[-1])
    if final_equity <= 0.0:
        return -100.0

    years = 0.0
    if isinstance(equity.index, pd.DatetimeIndex) and len(equity) >= 2:
        delta_days = (equity.index[-1] - equity.index[0]).total_seconds() / 86400.0
        if delta_days > 0.0:
            years = delta_days / 365.25

    if years <= 0.0:
        years = max(len(equity) - 1, 1) / periods_per_year

    if years <= 0.0:
        return 0.0

    return float(((final_equity / initial_capital) ** (1.0 / years) - 1.0) * 100.0)


def compute_annualized_volatility_pct(returns: pd.Series, periods_per_year: float = 252.0) -> float:
    if len(returns) < 2:
        return 0.0
    std = float(returns.std(ddof=1))
    if not np.isfinite(std) or std <= 0.0:
        return 0.0
    return float(std * np.sqrt(periods_per_year) * 100.0)


def compute_sharpe_ratio(
    returns: pd.Series,
    risk_free_rate: float = 0.0,
    periods_per_year: float = 252.0,
) -> float:
    if len(returns) < 2:
        return 0.0
    rf_period = risk_free_rate / periods_per_year
    excess = returns - rf_period
    std = float(excess.std(ddof=1))
    if not np.isfinite(std) or std <= 1e-12:
        return 0.0
    mean_excess = float(excess.mean())
    return float((mean_excess / std) * np.sqrt(periods_per_year))


def compute_sortino_ratio(
    returns: pd.Series,
    risk_free_rate: float = 0.0,
    periods_per_year: float = 252.0,
) -> float:
    if len(returns) < 2:
        return 0.0
    ret_std = float(returns.std(ddof=1))
    if not np.isfinite(ret_std) or ret_std <= 1e-12:
        return 0.0
    rf_period = risk_free_rate / periods_per_year
    excess = (returns - rf_period).to_numpy(dtype="float64")
    downside = np.minimum(0.0, excess)
    downside_dev = float(np.sqrt(np.mean(downside**2)))
    if not np.isfinite(downside_dev) or downside_dev <= 1e-12:
        return 0.0
    mean_excess = float(np.mean(excess))
    return float((mean_excess / downside_dev) * np.sqrt(periods_per_year))


def compute_max_drawdown_pct(equity: pd.Series) -> float:
    if equity.empty:
        return 0.0
    dd = compute_drawdown_series(equity)
    return float(dd.min())


def compute_trade_stats(trades: Sequence[TradeRecord]) -> tuple[float, float | None, int, int]:
    closed = [t for t in trades if t.status == "CLOSED"]
    open_count = sum(1 for t in trades if t.status == "OPEN")
    total_closed = len(closed)
    if total_closed == 0:
        return 0.0, 0.0, 0, open_count

    wins = [t for t in closed if t.net_pnl > 0.0]
    win_rate_pct = (len(wins) / total_closed) * 100.0

    gross_profit = sum(t.net_pnl for t in closed if t.net_pnl > 0.0)
    gross_loss = abs(sum(t.net_pnl for t in closed if t.net_pnl < 0.0))

    if gross_loss > 1e-12:
        profit_factor: float | None = float(gross_profit / gross_loss)
    elif gross_profit > 1e-12:
        profit_factor = None  # Infinite profit factor (no losing trades), JSON-safe null
    else:
        profit_factor = 0.0

    return float(win_rate_pct), profit_factor, total_closed, open_count


def compute_performance_metrics(
    equity: pd.Series,
    trades: Sequence[TradeRecord],
    initial_capital: float,
    risk_free_rate: float = 0.04,
    periods_per_year: float = 252.0,
) -> PerformanceMetrics:
    final_equity = float(equity.iloc[-1]) if not equity.empty else float(initial_capital)
    returns = equity.pct_change().replace([np.inf, -np.inf], np.nan).dropna()

    total_return_pct = compute_total_return_pct(initial_capital, final_equity)
    cagr_pct = compute_cagr_pct(equity, initial_capital, periods_per_year)
    ann_vol_pct = compute_annualized_volatility_pct(returns, periods_per_year)
    sharpe = compute_sharpe_ratio(returns, risk_free_rate, periods_per_year)
    sortino = compute_sortino_ratio(returns, risk_free_rate, periods_per_year)
    max_dd_pct = compute_max_drawdown_pct(equity)
    win_rate_pct, profit_factor, total_trades, open_trades = compute_trade_stats(trades)

    return PerformanceMetrics(
        initial_capital=float(initial_capital),
        final_equity=final_equity,
        net_profit=final_equity - float(initial_capital),
        total_return_pct=total_return_pct,
        cagr_pct=cagr_pct,
        annualized_volatility_pct=ann_vol_pct,
        sharpe_ratio=sharpe,
        sortino_ratio=sortino,
        max_drawdown_pct=max_dd_pct,
        win_rate_pct=win_rate_pct,
        profit_factor=profit_factor,
        total_trades=total_trades,
        open_trades=open_trades,
    )
