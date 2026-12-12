"use client";

import { Activity, Database, Menu, ShieldCheck, Terminal } from "lucide-react";
import type { BacktestMeta, HealthResponse } from "@/types/backtest";

interface TopBarProps {
  health: HealthResponse | null;
  healthError: boolean;
  meta: BacktestMeta | null;
  activeTab: "backtest" | "paper";
  onChangeTab: (tab: "backtest" | "paper") => void;
  onToggleMobileSidebar: () => void;
}

export function TopBar({
  health,
  healthError,
  meta,
  activeTab,
  onChangeTab,
  onToggleMobileSidebar,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#0D1119]/95 px-4 backdrop-blur">
      <div className="flex items-center gap-3">
        {activeTab === "backtest" && (
          <button
            id="mobile-sidebar-toggle"
            type="button"
            onClick={onToggleMobileSidebar}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-700 hover:text-white lg:hidden"
            aria-label="Toggle parameter sidebar"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}

        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Terminal className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="text-sm font-semibold tracking-wide text-slate-100">
              QUANTDECK
            </h1>
            <span className="hidden text-[11px] font-medium uppercase tracking-widest text-slate-500 xl:inline">
              Terminal
            </span>
          </div>
        </div>

        <nav
          aria-label="Workspace mode"
          className="ml-2 inline-flex rounded border border-slate-800 bg-[#0B0E14] p-0.5 text-xs"
        >
          <button
            id="tab-backtest"
            type="button"
            onClick={() => onChangeTab("backtest")}
            className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              activeTab === "backtest"
                ? "bg-slate-800 text-sky-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Backtest
          </button>
          <button
            id="tab-paper-trading"
            type="button"
            onClick={() => onChangeTab("paper")}
            className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              activeTab === "paper"
                ? "bg-slate-800 text-emerald-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Paper Trading
          </button>
        </nav>

        {activeTab === "backtest" && meta && (
          <div className="hidden items-center gap-2 border-l border-slate-800 pl-3 md:flex">
            <span className="num-mono rounded bg-slate-800/80 px-2 py-0.5 text-xs font-semibold text-sky-300">
              {meta.symbol}
            </span>
            <span className="num-mono text-xs text-slate-400">
              {meta.timeframe.toUpperCase()} · {meta.start_date} → {meta.end_date}
            </span>
            <span className="num-mono text-[11px] text-slate-500">
              ({meta.bars_count.toLocaleString()} bars)
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs">
        {meta && (
          <div className="hidden items-center gap-2 sm:flex">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                meta.cache_hit
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                  : "border-slate-700 bg-slate-800/70 text-slate-300"
              }`}
            >
              <Database className="h-3 w-3" />
              {meta.cache_hit ? "Parquet Cache" : "Live Feed"}
            </span>
            <span className="num-mono text-[11px] text-slate-400">
              {meta.compute_ms.toFixed(1)} ms
            </span>
          </div>
        )}

        <div className="hidden items-center gap-1.5 rounded border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-300 sm:inline-flex">
          <ShieldCheck className="h-3 w-3 text-sky-400" />
          <span className="uppercase tracking-wider">
            {health?.trading_mode || "paper"}
          </span>
        </div>

        <div
          id="api-health-indicator"
          className="inline-flex items-center gap-1.5 rounded border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px]"
        >
          <Activity
            className={`h-3 w-3 ${
              healthError
                ? "text-rose-400"
                : health
                ? "text-emerald-400"
                : "text-amber-400"
            }`}
          />
          <span className="font-medium text-slate-300">
            {healthError
              ? "API Offline"
              : health
              ? `Engine Online · ${health.data_provider}`
              : "Connecting…"}
          </span>
        </div>
      </div>
    </header>
  );
}
