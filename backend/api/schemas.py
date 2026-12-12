from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    data_provider: str
    trading_mode: str
    cache_enabled: bool


class ParameterSchema(BaseModel):
    name: str
    label: str
    type: Literal["int", "float", "select"]
    default: int | float | str
    description: str = ""
    min: int | float | None = None
    max: int | float | None = None
    step: int | float | None = None
    options: list[str] | None = None


class StrategySchema(BaseModel):
    id: str
    name: str
    description: str
    category: str
    parameters: list[ParameterSchema]


class StrategiesResponse(BaseModel):
    strategies: list[StrategySchema]


class BacktestRequest(BaseModel):
    symbol: str = Field(default="SPY", min_length=1, max_length=16)
    timeframe: Literal["1d", "1wk", "1h"] = "1d"
    start_date: date
    end_date: date
    initial_capital: float = Field(default=100_000.0, gt=0.0, le=1_000_000_000.0)
    commission_bps: float = Field(default=5.0, ge=0.0, le=500.0)
    slippage_bps: float = Field(default=5.0, ge=0.0, le=500.0)
    risk_free_rate: float = Field(default=0.04, ge=-0.05, le=0.25)
    execution_price: Literal["open", "close"] = "open"
    strategy_id: str = Field(default="dual_ma_crossover", min_length=1)
    parameters: dict[str, Any] = Field(default_factory=dict)

    @field_validator("symbol")
    @classmethod
    def normalize_symbol(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("Ticker symbol cannot be blank.")
        return cleaned

    @model_validator(mode="after")
    def validate_date_order(self) -> "BacktestRequest":
        if self.start_date >= self.end_date:
            raise ValueError("start_date must be strictly earlier than end_date.")
        return self


class BacktestMeta(BaseModel):
    symbol: str
    timeframe: str
    start_date: str
    end_date: str
    bars_count: int
    strategy_id: str
    strategy_name: str
    execution_price: str
    parameters: dict[str, Any]
    data_provider: str
    cache_hit: bool
    compute_ms: float
    warnings: list[str] = Field(default_factory=list)


class MetricsSummary(BaseModel):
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
    benchmark_final_equity: float
    benchmark_total_return_pct: float
    benchmark_cagr_pct: float
    benchmark_max_drawdown_pct: float
    benchmark_sharpe_ratio: float


class OHLCVBar(BaseModel):
    time: str
    open: float
    high: float
    low: float
    close: float
    volume: float


class IndicatorPoint(BaseModel):
    time: str
    value: float


class ReferenceLine(BaseModel):
    value: float
    color: str
    label: str


class IndicatorSeries(BaseModel):
    id: str
    label: str
    pane: Literal["price", "oscillator"]
    color: str
    values: list[IndicatorPoint]
    reference_lines: list[ReferenceLine] = Field(default_factory=list)


class TradeMarkerSchema(BaseModel):
    time: str
    position: Literal["belowBar", "aboveBar"]
    color: str
    shape: Literal["arrowUp", "arrowDown"]
    text: str
    side: Literal["BUY", "SELL"]
    price: float
    shares: float


class EquityPoint(BaseModel):
    time: str
    strategy_equity: float
    benchmark_equity: float


class DrawdownPoint(BaseModel):
    time: str
    strategy_drawdown_pct: float
    benchmark_drawdown_pct: float


class TradeLogEntry(BaseModel):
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
    status: Literal["CLOSED", "OPEN"]


class BacktestResponse(BaseModel):
    meta: BacktestMeta
    metrics: MetricsSummary
    ohlcv: list[OHLCVBar]
    indicators: list[IndicatorSeries]
    markers: list[TradeMarkerSchema]
    equity_curve: list[EquityPoint]
    drawdown_series: list[DrawdownPoint]
    trades: list[TradeLogEntry]
