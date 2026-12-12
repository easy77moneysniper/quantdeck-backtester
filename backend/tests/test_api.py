from __future__ import annotations

from fastapi.testclient import TestClient


def test_health_endpoint(api_client: TestClient) -> None:
    resp = api_client.get("/api/health", headers={"Origin": "http://localhost:3000"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:3000"
    body = resp.json()
    assert body["status"] == "ok"
    assert body["trading_mode"] == "paper"
    assert body["cache_enabled"] is True


def test_strategies_endpoint_schema(api_client: TestClient) -> None:
    resp = api_client.get("/api/strategies")
    assert resp.status_code == 200
    strategies = resp.json()["strategies"]
    assert len(strategies) >= 2

    by_id = {s["id"]: s for s in strategies}
    assert "dual_ma_crossover" in by_id
    assert "rsi_mean_reversion" in by_id

    ma_params = {p["name"]: p for p in by_id["dual_ma_crossover"]["parameters"]}
    assert ma_params["fast_window"]["min"] == 2
    assert ma_params["ma_type"]["options"] == ["SMA", "EMA"]


def test_backtest_endpoint_dual_ma_and_rsi(api_client: TestClient) -> None:
    payload = {
        "symbol": "spy",
        "timeframe": "1d",
        "start_date": "2023-01-02",
        "end_date": "2023-10-31",
        "initial_capital": 100000.0,
        "commission_bps": 5.0,
        "slippage_bps": 5.0,
        "risk_free_rate": 0.04,
        "execution_price": "open",
        "strategy_id": "dual_ma_crossover",
        "parameters": {"fast_window": 10, "slow_window": 25, "ma_type": "EMA"},
    }
    resp = api_client.post("/api/backtest", json=payload)
    assert resp.status_code == 200
    body = resp.json()

    assert body["meta"]["symbol"] == "SPY"
    assert body["meta"]["bars_count"] > 150
    assert len(body["ohlcv"]) == body["meta"]["bars_count"]
    assert len(body["equity_curve"]) == body["meta"]["bars_count"]
    assert len(body["drawdown_series"]) == body["meta"]["bars_count"]
    assert len(body["indicators"]) == 2
    assert len(body["trades"]) > 0
    assert len(body["markers"]) >= len(body["trades"])
    assert body["metrics"]["max_drawdown_pct"] <= 0.0

    # Second run hits local Parquet cache
    resp_cached = api_client.post("/api/backtest", json=payload)
    assert resp_cached.status_code == 200
    assert resp_cached.json()["meta"]["cache_hit"] is True

    # Run RSI Mean Reversion
    rsi_payload = {
        **payload,
        "strategy_id": "rsi_mean_reversion",
        "parameters": {"rsi_period": 14, "oversold": 35, "overbought": 65},
    }
    rsi_resp = api_client.post("/api/backtest", json=rsi_payload)
    assert rsi_resp.status_code == 200
    rsi_body = rsi_resp.json()
    assert rsi_body["indicators"][0]["pane"] == "oscillator"
    assert len(rsi_body["trades"]) > 0


def test_backtest_endpoint_rejects_invalid_inputs(api_client: TestClient) -> None:
    # fast_window >= slow_window -> 422
    bad_params = {
        "symbol": "SPY",
        "timeframe": "1d",
        "start_date": "2023-01-02",
        "end_date": "2023-10-31",
        "strategy_id": "dual_ma_crossover",
        "parameters": {"fast_window": 60, "slow_window": 20, "ma_type": "SMA"},
    }
    assert api_client.post("/api/backtest", json=bad_params).status_code == 422

    # start_date >= end_date -> 422
    bad_dates = {
        "symbol": "SPY",
        "timeframe": "1d",
        "start_date": "2023-10-31",
        "end_date": "2023-01-02",
        "strategy_id": "dual_ma_crossover",
        "parameters": {},
    }
    assert api_client.post("/api/backtest", json=bad_dates).status_code == 422
