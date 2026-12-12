from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

import numpy as np
import pandas as pd

from engine.metrics import (
    PerformanceMetrics,
    TradeRecord,
    compute_drawdown_series,
    compute_performance_metrics,
    periods_per_year_for_timeframe,
)
from engine.strategies.base import BaseStrategy, IndicatorOutput


@dataclass
class TradeMarker:
    time: str
    position: Literal["belowBar", "aboveBar"]
    color: str
    shape: Literal["arrowUp", "arrowDown"]
    text: str
    side: Literal["BUY", "SELL"]
    price: float
    shares: float


@dataclass
class BacktestOutput:
    df: pd.DataFrame
    target_positions: pd.Series
    executed_positions: pd.Series
    strategy_equity: pd.Series
    benchmark_equity: pd.Series
    strategy_drawdown: pd.Series
    benchmark_drawdown: pd.Series
    metrics: PerformanceMetrics
    benchmark_metrics: PerformanceMetrics
    indicators: list[IndicatorOutput] = field(default_factory=list)
    markers: list[TradeMarker] = field(default_factory=list)
    trades: list[TradeRecord] = field(default_factory=list)
    validated_params: dict[str, Any] = field(default_factory=dict)


def format_bar_time(ts: pd.Timestamp, timeframe: str) -> str:
    if timeframe in ("1d", "1wk"):
        return ts.strftime("%Y-%m-%d")
    return ts.strftime("%Y-%m-%dT%H:%M:%S")


class VectorizedBacktester:
    """
    Zero look-ahead vectorized backtesting engine.

    Signals computed strictly from bar `t` data (`target_positions[t]`) are shifted
    by one bar (`executed_positions[t+1] = target_positions[t]`) so fills occur at
    bar `t+1` open (default) or bar `t+1` close, with explicit slippage (bps) and
    commission (bps) accounting.
    """

    def run(
        self,
        df: pd.DataFrame,
        strategy: BaseStrategy,
        parameters: dict[str, Any] | None = None,
        initial_capital: float = 100_000.0,
        commission_bps: float = 5.0,
        slippage_bps: float = 5.0,
        risk_free_rate: float = 0.04,
        execution_price: Literal["open", "close"] = "open",
        timeframe: str = "1d",
    ) -> BacktestOutput:
        if df.empty or len(df) < 2:
            raise ValueError("At least 2 OHLCV bars are required to run a backtest.")
        if initial_capital <= 0.0:
            raise ValueError("initial_capital must be strictly positive.")
        if commission_bps < 0.0 or slippage_bps < 0.0:
            raise ValueError("commission_bps and slippage_bps must be non-negative.")

        validated_params = strategy.validate_parameters(parameters)
        strategy_result = strategy.generate_signals(df, validated_params)

        target_pos = strategy_result.target_positions.reindex(df.index).fillna(0).astype("int64")
        # Enforce strict zero look-ahead bias: signal on bar t executes on bar t+1
        exec_pos = target_pos.shift(1).fillna(0).astype("int64")

        n = len(df)
        close_arr = df["close"].to_numpy(dtype="float64")
        exec_price_arr = df[execution_price].to_numpy(dtype="float64")
        exec_pos_arr = exec_pos.to_numpy(dtype="int64")
        timestamps = df.index

        commission_rate = commission_bps / 10_000.0
        slippage_rate = slippage_bps / 10_000.0

        # Vectorized transition detection: +1 = BUY entry, -1 = SELL exit
        prev_pos_arr = np.empty(n, dtype="int64")
        prev_pos_arr[0] = 0
        prev_pos_arr[1:] = exec_pos_arr[:-1]
        delta_pos = exec_pos_arr - prev_pos_arr

        event_indices = np.flatnonzero(delta_pos != 0)

        cash_arr = np.empty(n, dtype="float64")
        shares_arr = np.empty(n, dtype="float64")

        current_cash = float(initial_capital)
        current_shares = 0.0
        cursor = 0

        trades: list[TradeRecord] = []
        markers: list[TradeMarker] = []
        open_entry: dict[str, Any] | None = None
        trade_counter = 0

        for idx in event_indices:
            # Fill segment prior to this trade event in vectorized slices
            if idx > cursor:
                cash_arr[cursor:idx] = current_cash
                shares_arr[cursor:idx] = current_shares

            raw_price = float(exec_price_arr[idx])
            bar_time_str = format_bar_time(timestamps[idx], timeframe)

            if delta_pos[idx] == 1 and current_shares == 0.0 and current_cash > 0.0:
                fill_price = raw_price * (1.0 + slippage_rate)
                denom = fill_price * (1.0 + commission_rate)
                shares_bought = current_cash / denom if denom > 0.0 else 0.0
                entry_fee = shares_bought * fill_price * commission_rate
                entry_cost = shares_bought * fill_price + entry_fee

                current_shares = shares_bought
                current_cash = max(0.0, current_cash - entry_cost)

                open_entry = {
                    "idx": int(idx),
                    "date": bar_time_str,
                    "price": fill_price,
                    "shares": shares_bought,
                    "fee": entry_fee,
                    "cost": entry_cost,
                }
                markers.append(
                    TradeMarker(
                        time=bar_time_str,
                        position="belowBar",
                        color="#10B981",
                        shape="arrowUp",
                        text=f"BUY {fill_price:.2f}",
                        side="BUY",
                        price=fill_price,
                        shares=shares_bought,
                    )
                )

            elif delta_pos[idx] == -1 and current_shares > 0.0 and open_entry is not None:
                fill_price = raw_price * (1.0 - slippage_rate)
                gross_proceeds = current_shares * fill_price
                exit_fee = gross_proceeds * commission_rate
                net_proceeds = gross_proceeds - exit_fee

                net_pnl = net_proceeds - open_entry["cost"]
                return_pct = (net_pnl / open_entry["cost"]) * 100.0 if open_entry["cost"] > 0.0 else 0.0

                trade_counter += 1
                trades.append(
                    TradeRecord(
                        trade_id=trade_counter,
                        entry_date=open_entry["date"],
                        exit_date=bar_time_str,
                        side="LONG",
                        entry_price=open_entry["price"],
                        exit_price=fill_price,
                        shares=open_entry["shares"],
                        entry_fee=open_entry["fee"],
                        exit_fee=exit_fee,
                        net_pnl=net_pnl,
                        return_pct=return_pct,
                        holding_bars=int(idx) - open_entry["idx"],
                        status="CLOSED",
                    )
                )
                markers.append(
                    TradeMarker(
                        time=bar_time_str,
                        position="aboveBar",
                        color="#F43F5E",
                        shape="arrowDown",
                        text=f"SELL {fill_price:.2f}",
                        side="SELL",
                        price=fill_price,
                        shares=current_shares,
                    )
                )

                current_cash += net_proceeds
                current_shares = 0.0
                open_entry = None

            cursor = int(idx)

        # Fill trailing segment through final bar
        if cursor < n:
            cash_arr[cursor:n] = current_cash
            shares_arr[cursor:n] = current_shares

        # Record any open position at end of window (marked to market at final close)
        if open_entry is not None and current_shares > 0.0:
            last_close = float(close_arr[-1])
            mtm_value = current_shares * last_close
            unrealized_pnl = mtm_value - open_entry["cost"]
            unrealized_ret = (unrealized_pnl / open_entry["cost"]) * 100.0 if open_entry["cost"] > 0.0 else 0.0
            trade_counter += 1
            trades.append(
                TradeRecord(
                    trade_id=trade_counter,
                    entry_date=open_entry["date"],
                    exit_date=format_bar_time(timestamps[-1], timeframe),
                    side="LONG",
                    entry_price=open_entry["price"],
                    exit_price=last_close,
                    shares=open_entry["shares"],
                    entry_fee=open_entry["fee"],
                    exit_fee=0.0,
                    net_pnl=unrealized_pnl,
                    return_pct=unrealized_ret,
                    holding_bars=(n - 1) - open_entry["idx"],
                    status="OPEN",
                )
            )

        # Vectorized mark-to-market equity curves
        strategy_equity_arr = cash_arr + shares_arr * close_arr
        benchmark_equity_arr = float(initial_capital) * (close_arr / float(close_arr[0]))

        strategy_equity = pd.Series(strategy_equity_arr, index=timestamps, dtype="float64")
        benchmark_equity = pd.Series(benchmark_equity_arr, index=timestamps, dtype="float64")

        strategy_drawdown = compute_drawdown_series(strategy_equity)
        benchmark_drawdown = compute_drawdown_series(benchmark_equity)

        ppy = periods_per_year_for_timeframe(timeframe)
        metrics = compute_performance_metrics(
            equity=strategy_equity,
            trades=trades,
            initial_capital=initial_capital,
            risk_free_rate=risk_free_rate,
            periods_per_year=ppy,
        )
        benchmark_metrics = compute_performance_metrics(
            equity=benchmark_equity,
            trades=[],
            initial_capital=initial_capital,
            risk_free_rate=risk_free_rate,
            periods_per_year=ppy,
        )

        return BacktestOutput(
            df=df,
            target_positions=target_pos,
            executed_positions=exec_pos,
            strategy_equity=strategy_equity,
            benchmark_equity=benchmark_equity,
            strategy_drawdown=strategy_drawdown,
            benchmark_drawdown=benchmark_drawdown,
            metrics=metrics,
            benchmark_metrics=benchmark_metrics,
            indicators=strategy_result.indicators,
            markers=markers,
            trades=trades,
            validated_params=validated_params,
        )
