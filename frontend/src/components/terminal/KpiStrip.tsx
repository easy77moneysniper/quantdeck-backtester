"use client";

import {
  formatCurrency,
  formatPercent,
  formatRatio,
  formatSignedCurrency,
} from "@/lib/format";
import type { MetricsSummary } from "@/types/backtest";

interface KpiStripProps {
  metrics: MetricsSummary | null;
  loading: boolean;
}

interface KpiItem {
  id: string;
  label: string;
  value: string;
  sublabel: string;
  tone: "emerald" | "rose" | "neutral";
}

export function KpiStrip({ metrics, loading }: KpiStripProps) {
  if (!metrics) {
    return (
      <section
        aria-label="Performance KPIs"
        className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6"
      >
        {[
          "Total Return",
          "Sharpe Ratio",
          "Max Drawdown",
          "Win Rate",
          "Profit Factor",
          "Final Equity",
        ].map((label) => (
          <div
            key={label}
            className="terminal-panel rounded-md px-3.5 py-3"
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              {label}
            </p>
            <div className="mt-2 h-6 w-24 animate-pulse rounded bg-slate-800/80" />
            <div className="mt-1.5 h-3.5 w-20 animate-pulse rounded bg-slate-800/50" />
          </div>
        ))}
      </section>
    );
  }

  const alphaPct = metrics.total_return_pct - metrics.benchmark_total_return_pct;

  const items: KpiItem[] = [
    {
      id: "kpi-total-return",
      label: "Total Return",
      value: formatPercent(metrics.total_return_pct, 2, true),
      sublabel: `CAGR ${formatPercent(metrics.cagr_pct, 1, true)} · α ${formatPercent(alphaPct, 1, true)}`,
      tone:
        metrics.total_return_pct > 0
          ? "emerald"
          : metrics.total_return_pct < 0
          ? "rose"
          : "neutral",
    },
    {
      id: "kpi-sharpe-ratio",
      label: "Sharpe Ratio",
      value: formatRatio(metrics.sharpe_ratio, 2),
      sublabel: `Sortino ${formatRatio(metrics.sortino_ratio, 2)} · B&H ${formatRatio(metrics.benchmark_sharpe_ratio, 2)}`,
      tone:
        metrics.sharpe_ratio >= 1
          ? "emerald"
          : metrics.sharpe_ratio < 0
          ? "rose"
          : "neutral",
    },
    {
      id: "kpi-max-drawdown",
      label: "Max Drawdown",
      value: formatPercent(metrics.max_drawdown_pct, 2, false),
      sublabel: `Vol ${formatPercent(metrics.annualized_volatility_pct, 1)} · B&H ${formatPercent(metrics.benchmark_max_drawdown_pct, 1)}`,
      tone: metrics.max_drawdown_pct < 0 ? "rose" : "neutral",
    },
    {
      id: "kpi-win-rate",
      label: "Win Rate",
      value: formatPercent(metrics.win_rate_pct, 1),
      sublabel: `${metrics.total_trades} closed${metrics.open_trades > 0 ? ` (+${metrics.open_trades} open)` : " trades"}`,
      tone:
        metrics.win_rate_pct >= 50
          ? "emerald"
          : metrics.total_trades > 0
          ? "rose"
          : "neutral",
    },
    {
      id: "kpi-profit-factor",
      label: "Profit Factor",
      value: formatRatio(metrics.profit_factor, 2),
      sublabel:
        metrics.profit_factor === null
          ? "Zero losing trades"
          : metrics.profit_factor >= 1.5
          ? "Strong edge"
          : metrics.profit_factor >= 1
          ? "Positive edge"
          : "Sub-1.0 edge",
      tone:
        metrics.profit_factor === null || metrics.profit_factor >= 1.2
          ? "emerald"
          : metrics.profit_factor < 1
          ? "rose"
          : "neutral",
    },
    {
      id: "kpi-final-equity",
      label: "Final Equity",
      value: formatCurrency(metrics.final_equity, 2),
      sublabel: `Net ${formatSignedCurrency(metrics.net_profit, 0)}`,
      tone:
        metrics.net_profit > 0
          ? "emerald"
          : metrics.net_profit < 0
          ? "rose"
          : "neutral",
    },
  ];

  const toneClass = {
    emerald: "text-emerald-400",
    rose: "text-rose-400",
    neutral: "text-slate-100",
  };

  return (
    <section
      aria-label="Performance KPIs"
      className={`grid grid-cols-2 gap-2.5 transition-opacity md:grid-cols-3 xl:grid-cols-6 ${
        loading ? "opacity-60" : "opacity-100"
      }`}
    >
      {items.map((item) => (
        <div
          key={item.id}
          id={item.id}
          className="terminal-panel rounded-md px-3.5 py-2.5 transition-colors hover:border-slate-700"
        >
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            {item.label}
          </p>
          <p
            className={`num-mono mt-1 text-lg font-semibold tracking-tight ${toneClass[item.tone]}`}
          >
            {item.value}
          </p>
          <p className="num-mono mt-0.5 truncate text-[11px] text-slate-500" title={item.sublabel}>
            {item.sublabel}
          </p>
        </div>
      ))}
    </section>
  );
}
