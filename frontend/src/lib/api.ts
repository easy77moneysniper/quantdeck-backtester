import type {
  BacktestRequest,
  BacktestResponse,
  HealthResponse,
  StrategiesResponse,
} from "@/types/backtest";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || ""
).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body?.detail)) {
      return body.detail
        .map((item: { loc?: string[]; msg?: string }) =>
          item.loc ? `${item.loc.slice(1).join(".")}: ${item.msg}` : item.msg
        )
        .join("; ");
    }
  } catch {
    // Fallback to HTTP status text
  }
  return `Request failed (${response.status} ${response.statusText})`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE_URL}/api/health`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(await parseErrorMessage(res), res.status);
  }
  return res.json();
}

export async function fetchStrategies(): Promise<StrategiesResponse> {
  const res = await fetch(`${API_BASE_URL}/api/strategies`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(await parseErrorMessage(res), res.status);
  }
  return res.json();
}

export async function executeBacktest(
  payload: BacktestRequest
): Promise<BacktestResponse> {
  const res = await fetch(`${API_BASE_URL}/api/backtest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new ApiError(await parseErrorMessage(res), res.status);
  }
  return res.json();
}
