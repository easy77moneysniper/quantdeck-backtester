import { ApiError } from "@/lib/api";
import type { PaperBotState, PaperOrder, PaperStatusResponse } from "@/types/paper";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || ""
).replace(/\/$/, "");

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status} ${res.statusText})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") msg = body.detail;
    } catch {
      // keep fallback
    }
    throw new ApiError(msg, res.status);
  }
  return res.json();
}

export async function fetchPaperStatus(): Promise<PaperStatusResponse> {
  const res = await fetch(`${API_BASE_URL}/api/paper/status`, {
    method: "GET",
    cache: "no-store",
  });
  return handleJson<PaperStatusResponse>(res);
}

export async function savePaperCredentials(payload: {
  api_key: string;
  api_secret: string;
}): Promise<{ configured: boolean }> {
  const res = await fetch(`${API_BASE_URL}/api/paper/credentials`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      base_url: "https://paper-api.alpaca.markets",
    }),
  });
  return handleJson<{ configured: boolean }>(res);
}

export async function savePaperBotConfig(payload: {
  symbol: string;
  timeframe: "1d" | "1wk";
  strategy_id: string;
  parameters: Record<string, number | string>;
  allocation_pct: number;
  poll_interval_seconds: number;
}): Promise<{ bot: PaperBotState }> {
  const res = await fetch(`${API_BASE_URL}/api/paper/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<{ bot: PaperBotState }>(res);
}

export async function startPaperBot(): Promise<{ bot: PaperBotState }> {
  const res = await fetch(`${API_BASE_URL}/api/paper/start`, { method: "POST" });
  return handleJson<{ bot: PaperBotState }>(res);
}

export async function stopPaperBot(): Promise<{ bot: PaperBotState }> {
  const res = await fetch(`${API_BASE_URL}/api/paper/stop`, { method: "POST" });
  return handleJson<{ bot: PaperBotState }>(res);
}

export async function stepPaperBot(): Promise<{
  evaluation: { action: string; target_signal: number; latest_close: number };
  bot: PaperBotState;
}> {
  const res = await fetch(`${API_BASE_URL}/api/paper/step`, { method: "POST" });
  return handleJson(res);
}

export async function submitManualPaperOrder(payload: {
  symbol: string;
  side: "buy" | "sell" | "close";
  qty: number;
}): Promise<{ order: PaperOrder }> {
  const res = await fetch(`${API_BASE_URL}/api/paper/order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<{ order: PaperOrder }>(res);
}
