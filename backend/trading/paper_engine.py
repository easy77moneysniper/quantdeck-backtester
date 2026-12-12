from __future__ import annotations

import asyncio
import math
from collections import deque
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any

from data.provider import MarketDataService
from engine.strategies import get_strategy
from trading.alpaca_client import AlpacaApiError, AlpacaPaperClient


@dataclass
class PaperBotConfig:
    symbol: str = "SPY"
    timeframe: str = "1d"
    strategy_id: str = "dual_ma_crossover"
    parameters: dict[str, Any] = field(
        default_factory=lambda: {"fast_window": 20, "slow_window": 50, "ma_type": "EMA"}
    )
    allocation_pct: float = 25.0
    poll_interval_seconds: int = 60


@dataclass
class ActivityEntry:
    timestamp: str
    level: str  # "INFO" | "ORDER" | "ERROR"
    message: str


class PaperTradingBot:
    """Evaluates strategy signals on latest bars and routes paper orders via AlpacaPaperClient."""

    def __init__(
        self,
        alpaca_client: AlpacaPaperClient,
        data_service: MarketDataService,
    ) -> None:
        self.client = alpaca_client
        self.data_service = data_service
        self.config = PaperBotConfig()

        self.running: bool = False
        self.last_run_at: str | None = None
        self.last_signal: int | None = None
        self.last_price: float | None = None
        self.last_action: str = "IDLE"
        self.last_error: str | None = None
        self.logs: deque[ActivityEntry] = deque(maxlen=50)
        self._task: asyncio.Task[None] | None = None

    def _log(self, level: str, message: str) -> None:
        self.logs.appendleft(
            ActivityEntry(
                timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
                level=level,
                message=message,
            )
        )

    def update_config(
        self,
        *,
        symbol: str,
        timeframe: str,
        strategy_id: str,
        parameters: dict[str, Any],
        allocation_pct: float,
        poll_interval_seconds: int,
    ) -> PaperBotConfig:
        strategy = get_strategy(strategy_id)
        validated_params = strategy.validate_parameters(parameters)
        if not (1.0 <= allocation_pct <= 100.0):
            raise ValueError("allocation_pct must be between 1 and 100.")
        if not (10 <= poll_interval_seconds <= 86400):
            raise ValueError("poll_interval_seconds must be between 10 and 86400.")

        self.config = PaperBotConfig(
            symbol=symbol.strip().upper(),
            timeframe=timeframe,
            strategy_id=strategy_id,
            parameters=validated_params,
            allocation_pct=float(allocation_pct),
            poll_interval_seconds=int(poll_interval_seconds),
        )
        self._log(
            "INFO",
            f"Updated bot config: {self.config.symbol} ({self.config.timeframe}) · {strategy.name} · {self.config.allocation_pct:.0f}% alloc",
        )
        return self.config

    def evaluate_once(self) -> dict[str, Any]:
        """Run one causal signal evaluation and submit a paper order if target position differs."""
        if not self.client.is_configured:
            raise AlpacaApiError(
                "Alpaca Paper API credentials are required before running paper execution.",
                status_code=400,
            )

        strategy = get_strategy(self.config.strategy_id)
        validated_params = strategy.validate_parameters(self.config.parameters)

        end_d = datetime.now(timezone.utc).date()
        lookback_days = 730 if self.config.timeframe == "1d" else 1460
        start_d = end_d - timedelta(days=lookback_days)

        bundle = self.data_service.get_ohlcv(
            symbol=self.config.symbol,
            start_date=start_d,
            end_date=end_d,
            interval=self.config.timeframe,
        )
        sig_result = strategy.generate_signals(bundle.df, validated_params)
        target_pos = int(sig_result.target_positions.iloc[-1])
        latest_close = float(bundle.df["close"].iloc[-1])

        account = self.client.get_account()
        current_pos = self.client.get_position(self.config.symbol)
        current_qty = float(current_pos["qty"]) if current_pos else 0.0

        self.last_run_at = datetime.now(timezone.utc).isoformat()
        self.last_signal = target_pos
        self.last_price = round(latest_close, 4)
        self.last_error = None

        order_submitted: dict[str, Any] | None = None

        if target_pos == 1 and current_qty <= 0.0:
            budget = float(account["buying_power"]) * (self.config.allocation_pct / 100.0)
            qty = math.floor(budget / latest_close) if latest_close > 0 else 0
            if qty >= 1:
                order_submitted = self.client.submit_order(
                    symbol=self.config.symbol,
                    qty=qty,
                    side="buy",
                    order_type="market",
                    time_in_force="day",
                )
                self.last_action = f"BUY {qty} {self.config.symbol} @ ~${latest_close:.2f}"
                self._log("ORDER", f"Signal=LONG (1), currently flat → Submitted {self.last_action}")
            else:
                self.last_action = f"HOLD FLAT (insufficient buying power for 1 share of {self.config.symbol})"
                self._log("INFO", self.last_action)

        elif target_pos == 0 and current_qty > 0.0:
            order_submitted = self.client.close_position(self.config.symbol)
            self.last_action = f"CLOSE {current_qty:g} {self.config.symbol} @ ~${latest_close:.2f}"
            self._log("ORDER", f"Signal=FLAT (0), holding {current_qty:g} → Submitted {self.last_action}")

        else:
            state_label = "LONG" if target_pos == 1 else "FLAT"
            self.last_action = f"HOLD {state_label} (qty={current_qty:g}, close=${latest_close:.2f})"
            self._log("INFO", f"Evaluated {self.config.symbol}: {self.last_action}")

        return {
            "symbol": self.config.symbol,
            "target_signal": target_pos,
            "latest_close": round(latest_close, 4),
            "action": self.last_action,
            "order": order_submitted,
        }

    async def start(self) -> None:
        if not self.client.is_configured:
            raise AlpacaApiError(
                "Configure Alpaca Paper API credentials before starting the bot.",
                status_code=400,
            )
        if self.running and self._task and not self._task.done():
            return
        self.running = True
        self._log("INFO", f"Started automated paper trading loop ({self.config.poll_interval_seconds}s interval).")
        self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self.running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        self._log("INFO", "Stopped automated paper trading loop.")

    async def _run_loop(self) -> None:
        while self.running:
            try:
                await asyncio.to_thread(self.evaluate_once)
            except Exception as exc:
                self.last_error = str(exc)
                self._log("ERROR", f"Evaluation error: {exc}")
            await asyncio.sleep(self.config.poll_interval_seconds)

    def state_dict(self) -> dict[str, Any]:
        return {
            "running": self.running,
            "symbol": self.config.symbol,
            "timeframe": self.config.timeframe,
            "strategy_id": self.config.strategy_id,
            "parameters": self.config.parameters,
            "allocation_pct": self.config.allocation_pct,
            "poll_interval_seconds": self.config.poll_interval_seconds,
            "last_run_at": self.last_run_at,
            "last_signal": self.last_signal,
            "last_price": self.last_price,
            "last_action": self.last_action,
            "last_error": self.last_error,
            "logs": [
                {"timestamp": e.timestamp, "level": e.level, "message": e.message}
                for e in self.logs
            ],
        }
