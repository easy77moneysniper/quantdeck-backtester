export interface PaperAccount {
  account_number: string;
  status: string;
  currency: string;
  equity: number;
  cash: number;
  buying_power: number;
  portfolio_value: number;
  day_pnl: number;
  day_pnl_pct: number;
  trading_blocked: boolean;
}

export interface PaperPosition {
  symbol: string;
  qty: number;
  side: string;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
  unrealized_plpc: number;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: string;
  type: string;
  qty: number;
  filled_qty: number;
  filled_avg_price: number | null;
  status: string;
  submitted_at: string;
}

export interface BotActivityEntry {
  timestamp: string;
  level: "INFO" | "ORDER" | "ERROR";
  message: string;
}

export interface PaperBotState {
  running: boolean;
  symbol: string;
  timeframe: "1d" | "1wk";
  strategy_id: string;
  parameters: Record<string, number | string>;
  allocation_pct: number;
  poll_interval_seconds: number;
  last_run_at: string | null;
  last_signal: number | null;
  last_price: number | null;
  last_action: string;
  last_error: string | null;
  logs: BotActivityEntry[];
}

export interface PaperStatusResponse {
  configured: boolean;
  paper_only: boolean;
  connection_error: string | null;
  account: PaperAccount | null;
  positions: PaperPosition[];
  orders: PaperOrder[];
  bot: PaperBotState;
}
