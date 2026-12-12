from __future__ import annotations

from typing import Any

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.paper_routes import get_alpaca_client, get_paper_bot
from api.routes import get_market_data_service
from data.cache import ParquetOHLCVCache
from data.provider import MarketDataService
from main import create_app
from tests.conftest import MockDataProvider, make_synthetic_ohlcv
from trading.alpaca_client import AlpacaApiError, validate_paper_base_url
from trading.paper_engine import PaperTradingBot


class FakeAlpacaPaperClient:
    """In-memory mock of AlpacaPaperClient for deterministic offline testing."""

    def __init__(self) -> None:
        self.is_configured = True
        self.buying_power = 50_000.0
        self.cash = 50_000.0
        self.equity = 100_000.0
        self.positions: dict[str, dict[str, Any]] = {}
        self.orders: list[dict[str, Any]] = []

    def update_credentials(self, api_key: str, api_secret: str, base_url: str | None = None) -> None:
        validate_paper_base_url(base_url or "https://paper-api.alpaca.markets")
        self.is_configured = True

    def get_account(self) -> dict[str, Any]:
        return {
            "account_number": "PA-TEST-001",
            "status": "ACTIVE",
            "currency": "USD",
            "equity": self.equity,
            "cash": self.cash,
            "buying_power": self.buying_power,
            "portfolio_value": self.equity,
            "day_pnl": 250.0,
            "day_pnl_pct": 0.25,
            "trading_blocked": False,
        }

    def get_positions(self) -> list[dict[str, Any]]:
        return list(self.positions.values())

    def get_position(self, symbol: str) -> dict[str, Any] | None:
        return self.positions.get(symbol.upper())

    def get_orders(self, status: str = "all", limit: int = 25) -> list[dict[str, Any]]:
        return self.orders[:limit]

    def submit_order(
        self,
        symbol: str,
        qty: float,
        side: str,
        order_type: str = "market",
        time_in_force: str = "day",
    ) -> dict[str, Any]:
        sym = symbol.upper()
        order = {
            "id": f"ord-{len(self.orders) + 1}",
            "symbol": sym,
            "side": side.upper(),
            "type": order_type.upper(),
            "qty": float(qty),
            "filled_qty": float(qty),
            "filled_avg_price": 120.0,
            "status": "filled",
            "submitted_at": "2026-12-12T10:00:00Z",
        }
        self.orders.insert(0, order)
        if side == "buy":
            self.positions[sym] = {
                "symbol": sym,
                "qty": float(qty),
                "side": "LONG",
                "avg_entry_price": 120.0,
                "current_price": 120.0,
                "market_value": float(qty) * 120.0,
                "unrealized_pl": 0.0,
                "unrealized_plpc": 0.0,
            }
        elif side == "sell":
            self.positions.pop(sym, None)
        return order

    def close_position(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        pos = self.positions.pop(sym, None)
        qty = float(pos["qty"]) if pos else 0.0
        order = {
            "id": f"ord-{len(self.orders) + 1}",
            "symbol": sym,
            "side": "SELL",
            "type": "MARKET",
            "qty": qty,
            "filled_qty": qty,
            "filled_avg_price": 120.0,
            "status": "filled",
            "submitted_at": "2026-12-12T10:05:00Z",
        }
        self.orders.insert(0, order)
        return order


def test_live_alpaca_url_is_blocked_for_safety() -> None:
    assert validate_paper_base_url("https://paper-api.alpaca.markets") == "https://paper-api.alpaca.markets"
    with pytest.raises(AlpacaApiError, match="Live trading URLs are blocked"):
        validate_paper_base_url("https://api.alpaca.markets")


def test_paper_bot_executes_buy_when_signal_is_long_and_closes_when_flat(tmp_path) -> None:
    # Build strongly uptrending prices so fast EMA > slow EMA at the final bar
    dates = pd.bdate_range("2025-01-01", periods=100)
    close = pd.Series([100.0 + i * 0.8 for i in range(100)], index=dates)
    up_df = pd.DataFrame(
        {"open": close - 0.2, "high": close + 0.5, "low": close - 0.5, "close": close, "volume": 1_000_000.0},
        index=dates,
    )

    provider = MockDataProvider(up_df)
    cache = ParquetOHLCVCache(cache_dir=tmp_path / "cache", ttl_hours=24)
    data_service = MarketDataService(provider=provider, cache=cache)
    fake_client = FakeAlpacaPaperClient()
    bot = PaperTradingBot(alpaca_client=fake_client, data_service=data_service)  # type: ignore[arg-type]

    bot.update_config(
        symbol="SPY",
        timeframe="1d",
        strategy_id="dual_ma_crossover",
        parameters={"fast_window": 5, "slow_window": 20, "ma_type": "EMA"},
        allocation_pct=20.0,
        poll_interval_seconds=60,
    )

    # First evaluation: signal=1, currently flat -> submits BUY order
    res1 = bot.evaluate_once()
    assert res1["target_signal"] == 1
    assert res1["order"] is not None
    assert res1["order"]["side"] == "BUY"
    assert "SPY" in fake_client.positions

    # Second evaluation with same signal: already long -> HOLD LONG (no duplicate order)
    res2 = bot.evaluate_once()
    assert res2["order"] is None
    assert "HOLD LONG" in res2["action"]

    # Now switch to downtrending data so fast EMA < slow EMA -> closes position
    down_close = pd.Series([200.0 - i * 1.2 for i in range(100)], index=dates)
    down_df = pd.DataFrame(
        {"open": down_close, "high": down_close + 0.5, "low": down_close - 0.5, "close": down_close, "volume": 1_000_000.0},
        index=dates,
    )
    bot.data_service = MarketDataService(
        provider=MockDataProvider(down_df),
        cache=ParquetOHLCVCache(cache_dir=tmp_path / "cache2", ttl_hours=24),
    )
    res3 = bot.evaluate_once()
    assert res3["target_signal"] == 0
    assert res3["order"] is not None
    assert res3["order"]["side"] == "SELL"
    assert "SPY" not in fake_client.positions


def test_paper_api_endpoints_contract(tmp_path) -> None:
    app = create_app()
    fake_client = FakeAlpacaPaperClient()
    df = make_synthetic_ohlcv(n_bars=120, start="2025-01-02")
    data_service = MarketDataService(
        provider=MockDataProvider(df),
        cache=ParquetOHLCVCache(cache_dir=tmp_path / "api_cache", ttl_hours=24),
    )
    bot = PaperTradingBot(alpaca_client=fake_client, data_service=data_service)  # type: ignore[arg-type]

    app.dependency_overrides[get_alpaca_client] = lambda: fake_client
    app.dependency_overrides[get_paper_bot] = lambda: bot
    app.dependency_overrides[get_market_data_service] = lambda: data_service

    client = TestClient(app)

    status_resp = client.get("/api/paper/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["configured"] is True
    assert status_resp.json()["paper_only"] is True
    assert status_resp.json()["account"]["equity"] == 100_000.0

    cfg_resp = client.post(
        "/api/paper/config",
        json={
            "symbol": "QQQ",
            "timeframe": "1d",
            "strategy_id": "rsi_mean_reversion",
            "parameters": {"rsi_period": 14, "oversold": 30, "overbought": 70},
            "allocation_pct": 15.0,
            "poll_interval_seconds": 30,
        },
    )
    assert cfg_resp.status_code == 200
    assert cfg_resp.json()["bot"]["symbol"] == "QQQ"

    order_resp = client.post("/api/paper/order", json={"symbol": "QQQ", "side": "buy", "qty": 5})
    assert order_resp.status_code == 200
    assert order_resp.json()["order"]["symbol"] == "QQQ"
    assert order_resp.json()["order"]["qty"] == 5.0
