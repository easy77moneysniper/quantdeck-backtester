export type Timeframe = "1d" | "1wk" | "1h";
export type ExecutionPriceMode = "open" | "close";

export interface HealthResponse {
  status: "ok";
  version: string;
  data_provider: string;
  trading_mode: string;
  cache_enabled: boolean;
}

export interface ParameterSchema {
  name: string;
  label: string;
  type: "int" | "float" | "select";
  default: number | string;
  description: string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

export interface StrategySchema {
  id: string;
  name: string;
  description: string;
  category: string;
  parameters: ParameterSchema[];
}

export interface StrategiesResponse {
  strategies: StrategySchema[];
}

export interface BacktestRequest {
  symbol: string;
  timeframe: Timeframe;
  start_date: string;
  end_date: string;
  initial_capital: number;
  commission_bps: number;
  slippage_bps: number;
  risk_free_rate: number;
  execution_price: ExecutionPriceMode;
  strategy_id: string;
  parameters: Record<string, number | string>;
}

export interface BacktestMeta {
  symbol: string;
  timeframe: string;
  start_date: string;
  end_date: string;
  bars_count: number;
  strategy_id: string;
  strategy_name: string;
  execution_price: string;
  parameters: Record<string, number | string>;
  data_provider: string;
  cache_hit: boolean;
  compute_ms: number;
  warnings: string[];
}

export interface MetricsSummary {
  initial_capital: number;
  final_equity: number;
  net_profit: number;
  total_return_pct: number;
  cagr_pct: number;
  annualized_volatility_pct: number;
  sharpe_ratio: number;
  sortino_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  profit_factor: number | null;
  total_trades: number;
  open_trades: number;
  benchmark_final_equity: number;
  benchmark_total_return_pct: number;
  benchmark_cagr_pct: number;
  benchmark_max_drawdown_pct: number;
  benchmark_sharpe_ratio: number;
}

export interface OHLCVBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorPoint {
  time: string;
  value: number;
}

export interface ReferenceLine {
  value: number;
  color: string;
  label: string;
}

export interface IndicatorSeries {
  id: string;
  label: string;
  pane: "price" | "oscillator";
  color: string;
  values: IndicatorPoint[];
  reference_lines: ReferenceLine[];
}

export interface TradeMarker {
  time: string;
  position: "belowBar" | "aboveBar";
  color: string;
  shape: "arrowUp" | "arrowDown";
  text: string;
  side: "BUY" | "SELL";
  price: number;
  shares: number;
}

export interface EquityPoint {
  time: string;
  strategy_equity: number;
  benchmark_equity: number;
}

export interface DrawdownPoint {
  time: string;
  strategy_drawdown_pct: number;
  benchmark_drawdown_pct: number;
}

export interface TradeLogEntry {
  trade_id: number;
  entry_date: string;
  exit_date: string;
  side: string;
  entry_price: number;
  exit_price: number;
  shares: number;
  entry_fee: number;
  exit_fee: number;
  net_pnl: number;
  return_pct: number;
  holding_bars: number;
  status: "CLOSED" | "OPEN";
}

export interface BacktestResponse {
  meta: BacktestMeta;
  metrics: MetricsSummary;
  ohlcv: OHLCVBar[];
  indicators: IndicatorSeries[];
  markers: TradeMarker[];
  equity_curve: EquityPoint[];
  drawdown_series: DrawdownPoint[];
  trades: TradeLogEntry[];
}
