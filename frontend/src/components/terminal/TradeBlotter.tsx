"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { exportTradesToCsv } from "@/lib/csv";
import {
  formatNumber,
  formatPercent,
  formatSignedCurrency,
} from "@/lib/format";
import type { TradeLogEntry } from "@/types/backtest";

interface TradeBlotterProps {
  trades: TradeLogEntry[];
  symbol: string;
  strategyId: string;
  selectedTradeId: number | null;
  onSelectTrade: (trade: TradeLogEntry) => void;
}

type SortKey =
  | "trade_id"
  | "entry_date"
  | "exit_date"
  | "side"
  | "entry_price"
  | "exit_price"
  | "shares"
  | "net_pnl"
  | "return_pct";

type FilterMode = "ALL" | "WINNERS" | "LOSERS";

export function TradeBlotter({
  trades,
  symbol,
  strategyId,
  selectedTradeId,
  onSelectTrade,
}: TradeBlotterProps) {
  const [sortKey, setSortKey] = useState<SortKey>("entry_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [filter, setFilter] = useState<FilterMode>("ALL");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState<number>(1);

  const filteredAndSorted = useMemo(() => {
    const filtered = trades.filter((t) => {
      if (filter === "WINNERS") return t.net_pnl > 0;
      if (filter === "LOSERS") return t.net_pnl < 0;
      return true;
    });

    return [...filtered].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      let cmp = 0;
      if (typeof valA === "number" && typeof valB === "number") {
        cmp = valA - valB;
      } else {
        cmp = String(valA).localeCompare(String(valB));
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [trades, filter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = filteredAndSorted.slice(startIdx, startIdx + pageSize);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "entry_date" || key === "trade_id" ? "desc" : "desc");
    }
    setPage(1);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="ml-1 inline h-3 w-3 text-slate-600" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="ml-1 inline h-3 w-3 text-sky-400" />
    ) : (
      <ArrowDown className="ml-1 inline h-3 w-3 text-sky-400" />
    );
  };

  const columns: Array<{ key: SortKey; label: string; align: "left" | "right" }> = [
    { key: "trade_id", label: "#", align: "left" },
    { key: "entry_date", label: "Entry Date", align: "left" },
    { key: "exit_date", label: "Exit Date", align: "left" },
    { key: "side", label: "Side", align: "left" },
    { key: "entry_price", label: "Entry Price", align: "right" },
    { key: "exit_price", label: "Exit Price", align: "right" },
    { key: "shares", label: "Shares", align: "right" },
    { key: "net_pnl", label: "Net PnL ($)", align: "right" },
    { key: "return_pct", label: "Return (%)", align: "right" },
  ];

  return (
    <section
      id="trade-blotter"
      aria-label="Executed Trade Blotter"
      className="terminal-panel overflow-hidden rounded-md"
    >
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#101621] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Trade Blotter
          </h2>
          <span className="num-mono rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-400">
            {filteredAndSorted.length} of {trades.length} trade
            {trades.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-slate-800 bg-[#0B0E14] p-0.5 text-[11px]">
            {(["ALL", "WINNERS", "LOSERS"] as FilterMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setFilter(mode);
                  setPage(1);
                }}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  filter === mode
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {mode === "ALL"
                  ? "All"
                  : mode === "WINNERS"
                  ? "Winners"
                  : "Losers"}
              </button>
            ))}
          </div>

          <Button
            id="export-csv-button"
            type="button"
            variant="outline"
            size="sm"
            disabled={trades.length === 0}
            onClick={() => exportTradesToCsv(filteredAndSorted, symbol, strategyId)}
            className="h-7 border-slate-700 bg-[#0B0E14] px-2.5 text-[11px] text-slate-200 hover:bg-slate-800 hover:text-white"
          >
            <Download className="mr-1.5 h-3 w-3 text-sky-400" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-[#0D121B]">
            <TableRow className="border-slate-800/80 hover:bg-transparent">
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  onClick={() => handleSort(col.key)}
                  className={`h-9 cursor-pointer select-none whitespace-nowrap px-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 transition-colors hover:text-slate-100 ${
                    col.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {col.label}
                  {renderSortIcon(col.key)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>

          <TableBody>
            {pageRows.length === 0 ? (
              <TableRow className="border-slate-800/60 hover:bg-transparent">
                <TableCell
                  colSpan={columns.length}
                  className="py-10 text-center text-xs text-slate-500"
                >
                  {trades.length === 0
                    ? "No executed trades for the selected strategy and window."
                    : "No trades match the active filter."}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((trade) => {
                const isWinner = trade.net_pnl > 0;
                const isLoser = trade.net_pnl < 0;
                const pnlColor = isWinner
                  ? "text-emerald-400"
                  : isLoser
                  ? "text-rose-400"
                  : "text-slate-300";
                const isSelected = selectedTradeId === trade.trade_id;

                return (
                  <TableRow
                    key={trade.trade_id}
                    onClick={() => onSelectTrade(trade)}
                    className={`cursor-pointer border-slate-800/60 text-xs transition-colors ${
                      isSelected
                        ? "bg-sky-500/10 hover:bg-sky-500/15"
                        : "hover:bg-slate-800/40"
                    }`}
                  >
                    <TableCell className="num-mono px-3.5 py-2 text-slate-400">
                      {trade.trade_id}
                    </TableCell>
                    <TableCell className="num-mono whitespace-nowrap px-3.5 py-2 text-slate-200">
                      {trade.entry_date}
                    </TableCell>
                    <TableCell className="num-mono whitespace-nowrap px-3.5 py-2 text-slate-200">
                      <span>{trade.exit_date}</span>
                      {trade.status === "OPEN" && (
                        <span className="ml-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.2 text-[10px] font-medium text-amber-300">
                          OPEN
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="px-3.5 py-2">
                      <span className="num-mono rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        {trade.side}
                      </span>
                    </TableCell>
                    <TableCell className="num-mono px-3.5 py-2 text-right text-slate-200">
                      ${formatNumber(trade.entry_price, 2)}
                    </TableCell>
                    <TableCell className="num-mono px-3.5 py-2 text-right text-slate-200">
                      ${formatNumber(trade.exit_price, 2)}
                    </TableCell>
                    <TableCell className="num-mono px-3.5 py-2 text-right text-slate-300">
                      {formatNumber(trade.shares, 2)}
                    </TableCell>
                    <TableCell
                      className={`num-mono px-3.5 py-2 text-right font-semibold ${pnlColor}`}
                    >
                      {formatSignedCurrency(trade.net_pnl, 2)}
                    </TableCell>
                    <TableCell
                      className={`num-mono px-3.5 py-2 text-right font-semibold ${pnlColor}`}
                    >
                      {formatPercent(trade.return_pct, 2, true)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Footer Pagination Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 bg-[#0D121B] px-4 py-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-2">
          <span>Rows per page:</span>
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="num-mono rounded border border-slate-800 bg-[#0B0E14] px-1.5 py-0.5 text-slate-200 outline-none focus:border-sky-500"
          >
            {[10, 25, 50].map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
          <span className="num-mono text-slate-500">
            {filteredAndSorted.length > 0
              ? `${startIdx + 1}–${Math.min(startIdx + pageSize, filteredAndSorted.length)} of ${filteredAndSorted.length}`
              : "0 rows"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="num-mono">
            Page {safePage} / {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-7 w-7 border-slate-800 bg-[#0B0E14] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-7 w-7 border-slate-800 bg-[#0B0E14] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
