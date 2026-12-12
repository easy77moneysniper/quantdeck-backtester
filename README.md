# QuantDeck — Full-Stack Quantitative Trading & Backtesting Platform

A decoupled quantitative research and backtesting terminal powered by a **Next.js (App Router, TypeScript)** institutional frontend and a **Python FastAPI** vectorized backtesting engine.

## Architecture

- **`/backend`** — Python 3.11+ FastAPI service with:
  - **Zero Look-Ahead Vectorized Backtesting Engine** (`/backend/engine`): Signals computed strictly on bar `t` execute at bar `t+1` open or close, with configurable commission (bps) and slippage (bps).
  - **Built-in Parameterized Strategies** (`/backend/engine/strategies`):
    1. *Dual Moving Average Crossover* (`fast_window`, `slow_window`, `ma_type`: `SMA`/`EMA`)
    2. *RSI Mean Reversion* (`rsi_period`, `oversold`, `overbought`)
  - **Quantitative Performance Metrics** (`/backend/engine/metrics.py`): Total Return, CAGR, Annualized Volatility, Sharpe Ratio, Sortino Ratio, Maximum Drawdown, Win Rate, Profit Factor, Total Trades, and Buy-and-Hold benchmark comparison.
  - **Pluggable Data Layer & Local Parquet Cache** (`/backend/data`): Abstract `DataProvider` interface with `YFinanceProvider` as the zero-key default (ready for Alpaca / Polygon.io implementations), OHLCV integrity validation, and local Parquet caching.
- **`/frontend`** — Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui + TradingView `lightweight-charts`:
  - Dark-mode institutional terminal aesthetic (`#0B0E14` canvas, slate hairlines, `JetBrains Mono` `tabular-nums`).
  - Schema-driven strategy parameter controls rendered dynamically from `GET /api/strategies`.
  - Synchronized GPU-accelerated Candlestick + Indicator Overlays + Trade Markers, Equity Curve vs. Buy-and-Hold, Underwater Drawdown, and conditional Oscillator sub-pane.
  - Sortable, paginated Trade Blotter with Winners/Losers filtering and CSV export.

## Quickstart

### 1. Environment Configuration
```bash
cp .env.example .env
```
All defaults use `DATA_PROVIDER=yfinance` and `TRADING_MODE=paper` with zero API keys required.

### 2. Backend Setup & Tests (`/backend`)
```bash
cd backend
uv venv .venv
source .venv/bin/activate
uv pip install -r requirements.txt

# Run unit & API integration tests (including metric math & zero look-ahead verification)
pytest

# Start FastAPI server on http://127.0.0.1:8000
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Frontend Setup (`/frontend`)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` in your browser.

## API Reference

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Service status, active data provider, trading mode (`paper`), and cache status |
| `/api/strategies` | `GET` | Available strategies and JSON parameter schemas (`min`, `max`, `step`, `default`, `options`) |
| `/api/backtest` | `POST` | Runs a backtest and returns KPI metrics, OHLCV bars, indicators, buy/sell markers, equity curve, underwater drawdown, and trade log |
