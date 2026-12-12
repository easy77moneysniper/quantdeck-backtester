import type { TradeLogEntry } from "@/types/backtest";

function escapeCsvField(value: string | number): string {
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTradesToCsv(
  trades: TradeLogEntry[],
  symbol: string,
  strategyId: string
): void {
  const headers = [
    "Trade #",
    "Entry Date",
    "Exit Date",
    "Side",
    "Status",
    "Entry Price",
    "Exit Price",
    "Shares",
    "Entry Fee ($)",
    "Exit Fee ($)",
    "Net PnL ($)",
    "Return (%)",
    "Holding Bars",
  ];

  const rows = trades.map((t) => [
    t.trade_id,
    t.entry_date,
    t.exit_date,
    t.side,
    t.status,
    t.entry_price.toFixed(4),
    t.exit_price.toFixed(4),
    t.shares.toFixed(4),
    t.entry_fee.toFixed(2),
    t.exit_fee.toFixed(2),
    t.net_pnl.toFixed(2),
    t.return_pct.toFixed(2),
    t.holding_bars,
  ]);

  const csvContent = [
    headers.map(escapeCsvField).join(","),
    ...rows.map((r) => r.map(escapeCsvField).join(",")),
  ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${symbol.toLowerCase()}_${strategyId}_trades.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
