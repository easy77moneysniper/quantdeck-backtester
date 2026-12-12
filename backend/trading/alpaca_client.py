from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import httpx

from config import settings


class AlpacaApiError(RuntimeError):
    """Raised when the Alpaca Paper API returns an error or is misconfigured."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass
class AlpacaCredentials:
    api_key: str
    api_secret: str
    base_url: str = "https://paper-api.alpaca.markets"

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key.strip() and self.api_secret.strip())


def validate_paper_base_url(base_url: str) -> str:
    cleaned = base_url.strip().rstrip("/")
    if not cleaned:
        return "https://paper-api.alpaca.markets"
    if "paper-api.alpaca.markets" not in cleaned:
        raise AlpacaApiError(
            "Live trading URLs are blocked. Only Alpaca Paper Trading (https://paper-api.alpaca.markets) is permitted.",
            status_code=400,
        )
    return cleaned


class AlpacaPaperClient:
    """Async/sync REST client for Alpaca Paper Trading v2 API."""

    def __init__(self, credentials: AlpacaCredentials | None = None) -> None:
        self._creds = credentials or AlpacaCredentials(
            api_key=settings.alpaca_api_key,
            api_secret=settings.alpaca_api_secret,
            base_url=validate_paper_base_url(settings.alpaca_base_url),
        )

    @property
    def is_configured(self) -> bool:
        return self._creds.is_configured

    def update_credentials(self, api_key: str, api_secret: str, base_url: str | None = None) -> None:
        safe_url = validate_paper_base_url(base_url or self._creds.base_url)
        self._creds = AlpacaCredentials(
            api_key=api_key.strip(),
            api_secret=api_secret.strip(),
            base_url=safe_url,
        )

    def _headers(self) -> dict[str, str]:
        if not self.is_configured:
            raise AlpacaApiError(
                "Alpaca Paper API credentials are not configured. Enter your Paper API Key & Secret or set ALPACA_API_KEY / ALPACA_API_SECRET in .env.",
                status_code=400,
            )
        return {
            "APCA-API-KEY-ID": self._creds.api_key,
            "APCA-API-SECRET-KEY": self._creds.api_secret,
            "Accept": "application/json",
        }

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> Any:
        url = f"{validate_paper_base_url(self._creds.base_url)}{path}"
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.request(
                    method=method,
                    url=url,
                    headers=self._headers(),
                    params=params,
                    json=json_body,
                )
        except httpx.HTTPError as exc:
            raise AlpacaApiError(f"Network error contacting Alpaca Paper API: {exc}", status_code=502) from exc

        if resp.status_code == 204:
            return {}

        if resp.status_code >= 400:
            detail = resp.text
            try:
                payload = resp.json()
                detail = payload.get("message") or payload.get("detail") or detail
            except Exception:
                pass
            raise AlpacaApiError(f"Alpaca API error ({resp.status_code}): {detail}", status_code=resp.status_code)

        return resp.json()

    def get_account(self) -> dict[str, Any]:
        data = self._request("GET", "/v2/account")
        equity = float(data.get("equity", 0.0))
        last_equity = float(data.get("last_equity", equity))
        return {
            "account_number": data.get("account_number", ""),
            "status": data.get("status", "UNKNOWN"),
            "currency": data.get("currency", "USD"),
            "equity": equity,
            "cash": float(data.get("cash", 0.0)),
            "buying_power": float(data.get("buying_power", 0.0)),
            "portfolio_value": float(data.get("portfolio_value", equity)),
            "day_pnl": equity - last_equity,
            "day_pnl_pct": ((equity / last_equity - 1.0) * 100.0) if last_equity > 0 else 0.0,
            "trading_blocked": bool(data.get("trading_blocked", False)),
        }

    def get_positions(self) -> list[dict[str, Any]]:
        raw = self._request("GET", "/v2/positions")
        positions: list[dict[str, Any]] = []
        for p in raw:
            positions.append(
                {
                    "symbol": p.get("symbol", ""),
                    "qty": float(p.get("qty", 0.0)),
                    "side": str(p.get("side", "long")).upper(),
                    "avg_entry_price": float(p.get("avg_entry_price", 0.0)),
                    "current_price": float(p.get("current_price", 0.0)),
                    "market_value": float(p.get("market_value", 0.0)),
                    "unrealized_pl": float(p.get("unrealized_pl", 0.0)),
                    "unrealized_plpc": float(p.get("unrealized_plpc", 0.0)) * 100.0,
                }
            )
        return positions

    def get_position(self, symbol: str) -> dict[str, Any] | None:
        clean = symbol.strip().upper()
        for pos in self.get_positions():
            if pos["symbol"] == clean:
                return pos
        return None

    def get_orders(self, status: str = "all", limit: int = 25) -> list[dict[str, Any]]:
        raw = self._request("GET", "/v2/orders", params={"status": status, "limit": limit, "direction": "desc"})
        orders: list[dict[str, Any]] = []
        for o in raw:
            orders.append(
                {
                    "id": o.get("id", ""),
                    "symbol": o.get("symbol", ""),
                    "side": str(o.get("side", "")).upper(),
                    "type": str(o.get("type", "")).upper(),
                    "qty": float(o.get("qty") or 0.0),
                    "filled_qty": float(o.get("filled_qty") or 0.0),
                    "filled_avg_price": float(o["filled_avg_price"]) if o.get("filled_avg_price") else None,
                    "status": o.get("status", ""),
                    "submitted_at": o.get("submitted_at") or "",
                }
            )
        return orders

    def submit_order(
        self,
        symbol: str,
        qty: float,
        side: Literal["buy", "sell"],
        order_type: Literal["market", "limit"] = "market",
        time_in_force: Literal["day", "gtc"] = "day",
    ) -> dict[str, Any]:
        if qty <= 0:
            raise AlpacaApiError("Order quantity must be positive.", status_code=422)
        payload = {
            "symbol": symbol.strip().upper(),
            "qty": str(int(qty) if float(qty).is_integer() else round(qty, 4)),
            "side": side,
            "type": order_type,
            "time_in_force": time_in_force,
        }
        o = self._request("POST", "/v2/orders", json_body=payload)
        return {
            "id": o.get("id", ""),
            "symbol": o.get("symbol", ""),
            "side": str(o.get("side", "")).upper(),
            "type": str(o.get("type", "")).upper(),
            "qty": float(o.get("qty") or qty),
            "filled_qty": float(o.get("filled_qty") or 0.0),
            "filled_avg_price": float(o["filled_avg_price"]) if o.get("filled_avg_price") else None,
            "status": o.get("status", ""),
            "submitted_at": o.get("submitted_at") or "",
        }

    def close_position(self, symbol: str) -> dict[str, Any]:
        clean = symbol.strip().upper()
        o = self._request("DELETE", f"/v2/positions/{clean}")
        return {
            "id": o.get("id", ""),
            "symbol": o.get("symbol", clean),
            "side": "SELL",
            "type": str(o.get("type", "market")).upper(),
            "qty": float(o.get("qty") or 0.0),
            "filled_qty": float(o.get("filled_qty") or 0.0),
            "filled_avg_price": float(o["filled_avg_price"]) if o.get("filled_avg_price") else None,
            "status": o.get("status", "accepted"),
            "submitted_at": o.get("submitted_at") or "",
        }
