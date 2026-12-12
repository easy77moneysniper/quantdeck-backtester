from __future__ import annotations

from functools import lru_cache
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.routes import get_market_data_service
from trading.alpaca_client import AlpacaApiError, AlpacaPaperClient
from trading.paper_engine import PaperTradingBot

paper_router = APIRouter(prefix="/api/paper", tags=["paper-trading"])


@lru_cache(maxsize=1)
def get_alpaca_client() -> AlpacaPaperClient:
    return AlpacaPaperClient()


@lru_cache(maxsize=1)
def get_paper_bot() -> PaperTradingBot:
    return PaperTradingBot(
        alpaca_client=get_alpaca_client(),
        data_service=get_market_data_service(),
    )


class PaperCredentialsRequest(BaseModel):
    api_key: str = Field(min_length=4, max_length=128)
    api_secret: str = Field(min_length=4, max_length=256)
    base_url: str = Field(default="https://paper-api.alpaca.markets")


class PaperConfigRequest(BaseModel):
    symbol: str = Field(default="SPY", min_length=1, max_length=16)
    timeframe: Literal["1d", "1wk"] = "1d"
    strategy_id: str = Field(default="dual_ma_crossover", min_length=1)
    parameters: dict[str, Any] = Field(default_factory=dict)
    allocation_pct: float = Field(default=25.0, ge=1.0, le=100.0)
    poll_interval_seconds: int = Field(default=60, ge=10, le=86400)


class PaperOrderRequest(BaseModel):
    symbol: str = Field(min_length=1, max_length=16)
    side: Literal["buy", "sell", "close"]
    qty: float = Field(default=1.0, gt=0.0, le=100_000.0)


@paper_router.get("/status")
def get_paper_status(
    client: AlpacaPaperClient = Depends(get_alpaca_client),
    bot: PaperTradingBot = Depends(get_paper_bot),
) -> dict[str, Any]:
    configured = client.is_configured
    account: dict[str, Any] | None = None
    positions: list[dict[str, Any]] = []
    orders: list[dict[str, Any]] = []
    connection_error: str | None = None

    if configured:
        try:
            account = client.get_account()
            positions = client.get_positions()
            orders = client.get_orders(status="all", limit=20)
        except AlpacaApiError as exc:
            connection_error = str(exc)

    return {
        "configured": configured,
        "paper_only": True,
        "connection_error": connection_error,
        "account": account,
        "positions": positions,
        "orders": orders,
        "bot": bot.state_dict(),
    }


@paper_router.post("/credentials")
def set_paper_credentials(
    payload: PaperCredentialsRequest,
    client: AlpacaPaperClient = Depends(get_alpaca_client),
) -> dict[str, Any]:
    try:
        client.update_credentials(
            api_key=payload.api_key,
            api_secret=payload.api_secret,
            base_url=payload.base_url,
        )
        account = client.get_account()
    except AlpacaApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {"configured": True, "account": account}


@paper_router.post("/config")
def update_paper_config(
    payload: PaperConfigRequest,
    bot: PaperTradingBot = Depends(get_paper_bot),
) -> dict[str, Any]:
    try:
        bot.update_config(
            symbol=payload.symbol,
            timeframe=payload.timeframe,
            strategy_id=payload.strategy_id,
            parameters=payload.parameters,
            allocation_pct=payload.allocation_pct,
            poll_interval_seconds=payload.poll_interval_seconds,
        )
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {"bot": bot.state_dict()}


@paper_router.post("/start")
async def start_paper_bot(
    bot: PaperTradingBot = Depends(get_paper_bot),
) -> dict[str, Any]:
    try:
        await bot.start()
    except AlpacaApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"bot": bot.state_dict()}


@paper_router.post("/stop")
async def stop_paper_bot(
    bot: PaperTradingBot = Depends(get_paper_bot),
) -> dict[str, Any]:
    await bot.stop()
    return {"bot": bot.state_dict()}


@paper_router.post("/step")
def evaluate_paper_step(
    bot: PaperTradingBot = Depends(get_paper_bot),
) -> dict[str, Any]:
    try:
        evaluation = bot.evaluate_once()
    except AlpacaApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"evaluation": evaluation, "bot": bot.state_dict()}


@paper_router.post("/order")
def submit_manual_paper_order(
    payload: PaperOrderRequest,
    client: AlpacaPaperClient = Depends(get_alpaca_client),
) -> dict[str, Any]:
    try:
        if payload.side == "close":
            order = client.close_position(payload.symbol)
        else:
            order = client.submit_order(
                symbol=payload.symbol,
                qty=payload.qty,
                side=payload.side,
            )
    except AlpacaApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {"order": order}
