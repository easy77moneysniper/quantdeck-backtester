"use client";

import { AlertTriangle, Loader2, Play, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import type {
  ExecutionPriceMode,
  StrategySchema,
  Timeframe,
} from "@/types/backtest";
import { DynamicParamControls } from "./DynamicParamControls";

const QUICK_TICKERS = ["SPY", "QQQ", "AAPL", "MSFT", "NVDA"];

export interface SidebarFormState {
  symbol: string;
  timeframe: Timeframe;
  startDate: string;
  endDate: string;
  initialCapital: number;
  commissionBps: number;
  slippageBps: number;
  riskFreeRatePct: number;
  executionPrice: ExecutionPriceMode;
  strategyId: string;
  parameters: Record<string, number | string>;
}

interface ControlSidebarProps {
  form: SidebarFormState;
  strategies: StrategySchema[];
  loading: boolean;
  error: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onUpdateField: <K extends keyof SidebarFormState>(
    key: K,
    value: SidebarFormState[K]
  ) => void;
  onSelectStrategy: (strategyId: string) => void;
  onUpdateParam: (name: string, value: number | string) => void;
  onApplyDatePreset: (years: number) => void;
  onRunBacktest: () => void;
}

export function ControlSidebar({
  form,
  strategies,
  loading,
  error,
  mobileOpen,
  onCloseMobile,
  onUpdateField,
  onSelectStrategy,
  onUpdateParam,
  onApplyDatePreset,
  onRunBacktest,
}: ControlSidebarProps) {
  const activeStrategy = strategies.find((s) => s.id === form.strategyId);

  const clientValidationError = (() => {
    if (!form.symbol.trim()) return "Enter a valid ticker symbol.";
    if (form.startDate >= form.endDate)
      return "Start date must precede end date.";
    if (form.initialCapital <= 0)
      return "Initial capital must be greater than $0.";
    if (
      form.strategyId === "dual_ma_crossover" &&
      Number(form.parameters.fast_window) >= Number(form.parameters.slow_window)
    ) {
      return "Fast Window must be strictly less than Slow Window.";
    }
    if (
      form.strategyId === "rsi_mean_reversion" &&
      Number(form.parameters.oversold) >= Number(form.parameters.overbought)
    ) {
      return "Oversold threshold must be less than Overbought threshold.";
    }
    return null;
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientValidationError && !loading) {
      onRunBacktest();
    }
  };

  const sidebarContent = (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="flex h-full flex-col bg-[#0E131C] text-slate-200"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Simulation Parameters
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {/* Market Instrument Section */}
        <section className="space-y-3">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Market & Window
          </p>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2 space-y-1.5">
              <Label
                htmlFor="ticker-input"
                className="text-xs font-medium text-slate-300"
              >
                Ticker Symbol
              </Label>
              <Input
                id="ticker-input"
                value={form.symbol}
                onChange={(e) =>
                  onUpdateField("symbol", e.target.value.toUpperCase())
                }
                placeholder="SPY"
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs font-semibold uppercase tracking-wider text-white placeholder:text-slate-600"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="timeframe-select"
                className="text-xs font-medium text-slate-300"
              >
                Interval
              </Label>
              <Select
                value={form.timeframe}
                onValueChange={(val) =>
                  onUpdateField("timeframe", val as Timeframe)
                }
              >
                <SelectTrigger
                  id="timeframe-select"
                  className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-slate-800 bg-[#111722] text-slate-100">
                  <SelectItem value="1d" className="num-mono text-xs">
                    1D
                  </SelectItem>
                  <SelectItem value="1wk" className="num-mono text-xs">
                    1W
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_TICKERS.map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => onUpdateField("symbol", tk)}
                className={`num-mono rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  form.symbol === tk
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border-slate-800 bg-[#0B0E14] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                {tk}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label
                htmlFor="start-date-input"
                className="text-xs font-medium text-slate-300"
              >
                Start Date
              </Label>
              <Input
                id="start-date-input"
                type="date"
                value={form.startDate}
                onChange={(e) => onUpdateField("startDate", e.target.value)}
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] px-2 text-[11px] text-slate-200"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="end-date-input"
                className="text-xs font-medium text-slate-300"
              >
                End Date
              </Label>
              <Input
                id="end-date-input"
                type="date"
                value={form.endDate}
                onChange={(e) => onUpdateField("endDate", e.target.value)}
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] px-2 text-[11px] text-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[1, 3, 5].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => onApplyDatePreset(yr)}
                className="num-mono rounded border border-slate-800 bg-[#0B0E14] py-1 text-[11px] text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
              >
                {yr}Y Range
              </button>
            ))}
          </div>
        </section>

        <Separator className="bg-slate-800/80" />

        {/* Portfolio & Execution Friction */}
        <section className="space-y-3">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Capital & Execution Costs
          </p>

          <div className="space-y-1.5">
            <Label
              htmlFor="initial-capital-input"
              className="text-xs font-medium text-slate-300"
            >
              Initial Capital (USD)
            </Label>
            <Input
              id="initial-capital-input"
              type="number"
              min={100}
              step="any"
              value={form.initialCapital}
              onChange={(e) =>
                onUpdateField(
                  "initialCapital",
                  Math.max(0, Number(e.target.value))
                )
              }
              className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label
                htmlFor="commission-input"
                className="text-xs font-medium text-slate-300"
              >
                Commission (bps)
              </Label>
              <Input
                id="commission-input"
                type="number"
                min={0}
                max={500}
                step={0.5}
                value={form.commissionBps}
                onChange={(e) =>
                  onUpdateField(
                    "commissionBps",
                    Math.max(0, Number(e.target.value))
                  )
                }
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="slippage-input"
                className="text-xs font-medium text-slate-300"
              >
                Slippage (bps)
              </Label>
              <Input
                id="slippage-input"
                type="number"
                min={0}
                max={500}
                step={0.5}
                value={form.slippageBps}
                onChange={(e) =>
                  onUpdateField(
                    "slippageBps",
                    Math.max(0, Number(e.target.value))
                  )
                }
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label
                htmlFor="rf-rate-input"
                className="text-xs font-medium text-slate-300"
              >
                Risk-Free (%)
              </Label>
              <Input
                id="rf-rate-input"
                type="number"
                min={0}
                max={20}
                step={0.25}
                value={form.riskFreeRatePct}
                onChange={(e) =>
                  onUpdateField("riskFreeRatePct", Number(e.target.value))
                }
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="exec-price-select"
                className="text-xs font-medium text-slate-300"
              >
                Fill (t+1)
              </Label>
              <Select
                value={form.executionPrice}
                onValueChange={(val) =>
                  onUpdateField("executionPrice", val as ExecutionPriceMode)
                }
              >
                <SelectTrigger
                  id="exec-price-select"
                  className="h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-slate-800 bg-[#111722] text-slate-100">
                  <SelectItem value="open" className="text-xs">
                    Next Open
                  </SelectItem>
                  <SelectItem value="close" className="text-xs">
                    Next Close
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        <Separator className="bg-slate-800/80" />

        {/* Strategy & Dynamic Schema Parameters */}
        <section className="space-y-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Strategy & Parameters
          </p>

          <div className="space-y-1.5">
            <Label
              htmlFor="strategy-select"
              className="text-xs font-medium text-slate-300"
            >
              Active Strategy
            </Label>
            <Select
              value={form.strategyId}
              onValueChange={onSelectStrategy}
              disabled={!strategies.length}
            >
              <SelectTrigger
                id="strategy-select"
                className="h-9 border-slate-800 bg-[#0B0E14] text-xs font-medium text-slate-100"
              >
                <SelectValue placeholder="Loading strategies…" />
              </SelectTrigger>
              <SelectContent className="border-slate-800 bg-[#111722] text-slate-100">
                {strategies.map((s) => (
                  <SelectItem
                    key={s.id}
                    value={s.id}
                    className="text-xs focus:bg-slate-800 focus:text-white"
                  >
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeStrategy && (
              <p className="text-[11px] leading-relaxed text-slate-400">
                {activeStrategy.description}
              </p>
            )}
          </div>

          {activeStrategy && (
            <div className="rounded-md border border-slate-800/90 bg-[#0B0E14]/70 p-3">
              <DynamicParamControls
                schema={activeStrategy.parameters}
                values={form.parameters}
                onChange={onUpdateParam}
              />
            </div>
          )}
        </section>

        {(clientValidationError || error) && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{clientValidationError || error}</span>
          </div>
        )}
      </div>

      <div className="border-t border-slate-800/90 bg-[#0C1018] p-4">
        <Button
          id="run-backtest-button"
          type="submit"
          disabled={loading || Boolean(clientValidationError) || !strategies.length}
          className="h-9 w-full bg-sky-500 text-xs font-semibold tracking-wide text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              Executing Simulation…
            </>
          ) : (
            <>
              <Play className="mr-2 h-3.5 w-3.5 fill-current" />
              Run Backtest
            </>
          )}
        </Button>
      </div>
    </form>
  );

  return (
    <>
      {/* Desktop fixed-width institutional sidebar */}
      <aside className="hidden w-[308px] shrink-0 border-r border-slate-800/90 lg:block">
        <div className="sticky top-12 h-[calc(100vh-3rem)]">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-50 h-full w-[308px] max-w-[85vw] border-r border-slate-800 shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
