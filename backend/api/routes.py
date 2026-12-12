from __future__ import annotations

import math
import time
from functools import lru_cache

import numpy as np
from fastapi import APIRouter, Depends, HTTPException

from api.schemas import (
    BacktestMeta,
    BacktestRequest,
    BacktestResponse,
    DrawdownPoint,
    EquityPoint,
    HealthResponse,
    IndicatorPoint,
    IndicatorSeries,
    MetricsSummary,
    OHLCVBar,
    ReferenceLine,
    StrategiesResponse,
    StrategySchema,
    TradeLogEntry,
    TradeMarkerSchema,
)
from config import settings
from data.provider import DataProviderError, MarketDataService, SymbolNotFoundError
from engine.backtester import VectorizedBacktester, format_bar_time
from engine.strategies import get_strategy, list_strategies

router = APIRouter(prefix="/api", tags=["quant-backtester"])


@lru_cache(maxsize=1)
def get_market_data_service() -> MarketDataService:
    return MarketDataService()


@lru_cache(maxsize=1)
def get_backtester() -> VectorizedBacktester:
    return VectorizedBacktester()


def _safe_round(value: float | None, digits: int = 4) -> float | None:
    if value is None:
        return None
    if not math.isfinite(value):
        return None
    return round(float(value), digits)


@router.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    return HealthResponse(
        status="ok",
        version=settings.app_version,
        data_provider=settings.data_provider,
        trading_mode=settings.trading_mode,
        cache_enabled=True,
    )


@router.get("/strategies", response_model=StrategiesResponse)
def get_strategies() -> StrategiesResponse:
    schemas = [StrategySchema(**strategy.schema_dict()) for strategy in list_strategies()]
    return StrategiesResponse(strategies=schemas)


@router.post("/backtest", response_model=BacktestResponse)
def run_backtest(
    payload: BacktestRequest,
    data_service: MarketDataService = Depends(get_market_data_service),
    backtester: VectorizedBacktester = Depends(get_backtester),
) -> BacktestResponse:
    t0 = time.perf_counter()

    try:
        strategy = get_strategy(payload.strategy_id)
    except KeyError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        validated_params = strategy.validate_parameters(payload.parameters)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        data_bundle = data_service.get_ohlcv(
            symbol=payload.symbol,
            start_date=payload.start_date,
            end_date=payload.end_date,
            interval=payload.timeframe,
        )
    except SymbolNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except DataProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        result = backtester.run(
            df=data_bundle.df,
            strategy=strategy,
            parameters=validated_params,
            initial_capital=payload.initial_capital,
            commission_bps=payload.commission_bps,
            slippage_bps=payload.slippage_bps,
            risk_free_rate=payload.risk_free_rate,
            execution_price=payload.execution_price,
            timeframe=payload.timeframe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    df = result.df
    time_strings = [format_bar_time(ts, payload.timeframe) for ts in df.index]

    ohlcv_bars = [
        OHLCVBar(
            time=t_str,
            open=round(float(o), 4),
            high=round(float(h), 4),
            low=round(float(l), 4),
            close=round(float(c), 4),
            volume=round(float(v), 2),
        )
        for t_str, o, h, l, c, v in zip(
            time_strings,
            df["open"].to_numpy(),
            df["high"].to_numpy(),
            df["low"].to_numpy(),
            df["close"].to_numpy(),
            df["volume"].to_numpy(),
        )
    ]

    indicator_series_list: list[IndicatorSeries] = []
    for ind in result.indicators:
        vals = ind.series.to_numpy(dtype="float64")
        points = [
            IndicatorPoint(time=t_str, value=round(float(v), 4))
            for t_str, v in zip(time_strings, vals)
            if np.isfinite(v)
        ]
        indicator_series_list.append(
            IndicatorSeries(
                id=ind.id,
                label=ind.label,
                pane=ind.pane,
                color=ind.color,
                values=points,
                reference_lines=[ReferenceLine(**ref) for ref in ind.reference_lines],
            )
        )

    markers = [
        TradeMarkerSchema(
            time=m.time,
            position=m.position,
            color=m.color,
            shape=m.shape,
            text=m.text,
            side=m.side,
            price=round(float(m.price), 4),
            shares=round(float(m.shares), 4),
        )
        for m in result.markers
    ]

    equity_curve = [
        EquityPoint(
            time=t_str,
            strategy_equity=round(float(se), 2),
            benchmark_equity=round(float(be), 2),
        )
        for t_str, se, be in zip(
            time_strings,
            result.strategy_equity.to_numpy(),
            result.benchmark_equity.to_numpy(),
        )
    ]

    drawdown_series = [
        DrawdownPoint(
            time=t_str,
            strategy_drawdown_pct=round(float(sd), 4),
            benchmark_drawdown_pct=round(float(bd), 4),
        )
        for t_str, sd, bd in zip(
            time_strings,
            result.strategy_drawdown.to_numpy(),
            result.benchmark_drawdown.to_numpy(),
        )
    ]

    trades = [
        TradeLogEntry(
            trade_id=t.trade_id,
            entry_date=t.entry_date,
            exit_date=t.exit_date,
            side=t.side,
            entry_price=round(float(t.entry_price), 4),
            exit_price=round(float(t.exit_price), 4),
            shares=round(float(t.shares), 4),
            entry_fee=round(float(t.entry_fee), 2),
            exit_fee=round(float(t.exit_fee), 2),
            net_pnl=round(float(t.net_pnl), 2),
            return_pct=round(float(t.return_pct), 2),
            holding_bars=t.holding_bars,
            status=t.status,  # type: ignore[arg-type]
        )
        for t in result.trades
    ]

    m = result.metrics
    bm = result.benchmark_metrics
    metrics_summary = MetricsSummary(
        initial_capital=round(m.initial_capital, 2),
        final_equity=round(m.final_equity, 2),
        net_profit=round(m.net_profit, 2),
        total_return_pct=round(m.total_return_pct, 2),
        cagr_pct=round(m.cagr_pct, 2),
        annualized_volatility_pct=round(m.annualized_volatility_pct, 2),
        sharpe_ratio=round(m.sharpe_ratio, 3),
        sortino_ratio=round(m.sortino_ratio, 3),
        max_drawdown_pct=round(m.max_drawdown_pct, 2),
        win_rate_pct=round(m.win_rate_pct, 2),
        profit_factor=_safe_round(m.profit_factor, 3),
        total_trades=m.total_trades,
        open_trades=m.open_trades,
        benchmark_final_equity=round(bm.final_equity, 2),
        benchmark_total_return_pct=round(bm.total_return_pct, 2),
        benchmark_cagr_pct=round(bm.cagr_pct, 2),
        benchmark_max_drawdown_pct=round(bm.max_drawdown_pct, 2),
        benchmark_sharpe_ratio=round(bm.sharpe_ratio, 3),
    )

    compute_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    meta = BacktestMeta(
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        start_date=time_strings[0],
        end_date=time_strings[-1],
        bars_count=len(df),
        strategy_id=strategy.id,
        strategy_name=strategy.name,
        execution_price=payload.execution_price,
        parameters=result.validated_params,
        data_provider=data_bundle.provider_name,
        cache_hit=data_bundle.cache_hit,
        compute_ms=compute_ms,
        warnings=data_bundle.warnings,
    )

    return BacktestResponse(
        meta=meta,
        metrics=metrics_summary,
        ohlcv=ohlcv_bars,
        indicators=indicator_series_list,
        markers=markers,
        equity_curve=equity_curve,
        drawdown_series=drawdown_series,
        trades=trades,
    )
