"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Zap,
} from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatSignedCurrency,
} from "@/lib/format";
import {
  fetchPaperStatus,
  savePaperBotConfig,
  savePaperCredentials,
  startPaperBot,
  stepPaperBot,
  stopPaperBot,
  submitManualPaperOrder,
} from "@/lib/paperApi";
import type { StrategySchema } from "@/types/backtest";
import type { PaperStatusResponse } from "@/types/paper";
import { DynamicParamControls } from "./DynamicParamControls";

interface PaperTradingConsoleProps {
  strategies: StrategySchema[];
}

export function PaperTradingConsole({ strategies }: PaperTradingConsoleProps) {
  const [status, setStatus] = useState<PaperStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alpaca Paper credentials form (session memory in backend, never persisted to disk)
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [showCredsForm, setShowCredsForm] = useState(false);

  // Bot config state
  const [symbol, setSymbol] = useState("SPY");
  const [timeframe, setTimeframe] = useState<"1d" | "1wk">("1d");
  const [strategyId, setStrategyId] = useState("dual_ma_crossover");
  const [parameters, setParameters] = useState<Record<string, number | string>>({
    fast_window: 20,
    slow_window: 50,
    ma_type: "EMA",
  });
  const [allocationPct, setAllocationPct] = useState(25);
  const [pollSeconds, setPollSeconds] = useState(60);

  // Quick manual order state
  const [manualQty, setManualQty] = useState(1);

  const loadStatus = useCallback(async (syncConfig = false) => {
    try {
      const res = await fetchPaperStatus();
      setStatus(res);
      setError(res.connection_error);
      if (syncConfig && res.bot) {
        setSymbol(res.bot.symbol);
        setTimeframe(res.bot.timeframe);
        setStrategyId(res.bot.strategy_id);
        setParameters(res.bot.parameters);
        setAllocationPct(res.bot.allocation_pct);
        setPollSeconds(res.bot.poll_interval_seconds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load paper trading status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      if (active) await loadStatus(true);
    }
    void init();
    const timer = setInterval(() => {
      void loadStatus(false);
    }, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadStatus]);

  const activeStrategy = strategies.find((s) => s.id === strategyId);

  const handleSelectStrategy = (id: string) => {
    setStrategyId(id);
    const found = strategies.find((s) => s.id === id);
    if (found) {
      const defaults: Record<string, number | string> = {};
      for (const p of found.parameters) defaults[p.name] = p.default;
      setParameters(defaults);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction("creds");
    setError(null);
    setNotice(null);
    try {
      await savePaperCredentials({ api_key: apiKey, api_secret: apiSecret });
      setApiKey("");
      setApiSecret("");
      setShowCredsForm(false);
      setNotice("Connected to Alpaca Paper Trading account.");
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect Alpaca Paper API.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async () => {
    setBusyAction("config");
    setError(null);
    setNotice(null);
    try {
      await savePaperBotConfig({
        symbol,
        timeframe,
        strategy_id: strategyId,
        parameters,
        allocation_pct: allocationPct,
        poll_interval_seconds: pollSeconds,
      });
      setNotice("Bot strategy configuration saved.");
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update bot config.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleBot = async () => {
    const isRunning = status?.bot.running;
    setBusyAction("toggle");
    setError(null);
    setNotice(null);
    try {
      if (!isRunning) {
        await savePaperBotConfig({
          symbol,
          timeframe,
          strategy_id: strategyId,
          parameters,
          allocation_pct: allocationPct,
          poll_interval_seconds: pollSeconds,
        });
        await startPaperBot();
        setNotice("Automated paper trading bot started.");
      } else {
        await stopPaperBot();
        setNotice("Paper trading bot stopped.");
      }
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle paper bot.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleStepNow = async () => {
    setBusyAction("step");
    setError(null);
    setNotice(null);
    try {
      await savePaperBotConfig({
        symbol,
        timeframe,
        strategy_id: strategyId,
        parameters,
        allocation_pct: allocationPct,
        poll_interval_seconds: pollSeconds,
      });
      const res = await stepPaperBot();
      setNotice(`Signal evaluated: ${res.evaluation.action}`);
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to evaluate signal.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualOrder = async (side: "buy" | "sell" | "close") => {
    setBusyAction(`order-${side}`);
    setError(null);
    setNotice(null);
    try {
      const res = await submitManualPaperOrder({ symbol, side, qty: manualQty });
      setNotice(`Submitted paper ${res.order.side} order for ${res.order.symbol} (${res.order.status}).`);
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit paper order.");
    } finally {
      setBusyAction(null);
    }
  };

  const account = status?.account ?? null;
  const bot = status?.bot ?? null;

  return (
    <div id="paper-trading-console" className="mx-auto max-w-7xl space-y-4 p-4">
      {/* Paper Safety & Alpaca Connection Banner */}
      <section className="terminal-panel rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded border ${
                status?.configured && !status.connection_error
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-400"
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Alpaca Paper Trading Execution
                </h2>
                <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  Paper Sandbox Only
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {status?.configured && account
                  ? `Connected to Alpaca Paper Account ${account.account_number} (${account.status})`
                  : "Connect free Alpaca Paper Trading API keys (or set ALPACA_API_KEY / ALPACA_API_SECRET in .env) to route simulated orders."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="https://app.alpaca.markets/paper/dashboard/overview"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B0E14] px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-600 hover:text-white"
            >
              Get Paper Keys
              <ExternalLink className="h-3 w-3" />
            </a>
            <Button
              id="toggle-alpaca-creds"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowCredsForm((v) => !v)}
              className="h-8 border-slate-700 bg-[#0B0E14] text-xs text-slate-200 hover:bg-slate-800"
            >
              <KeyRound className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
              {status?.configured ? "Update Keys" : "Connect Alpaca Keys"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => loadStatus(false)}
              className="h-8 w-8 border-slate-700 bg-[#0B0E14] text-slate-300 hover:bg-slate-800"
              aria-label="Refresh paper status"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {(showCredsForm || (!loading && !status?.configured)) && (
          <form
            onSubmit={handleSaveCredentials}
            className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-4 md:grid-cols-3"
          >
            <div className="space-y-1">
              <Label htmlFor="alpaca-key-input" className="text-xs text-slate-300">
                Alpaca Paper API Key ID
              </Label>
              <Input
                id="alpaca-key-input"
                type="password"
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="PK..."
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="alpaca-secret-input" className="text-xs text-slate-300">
                Alpaca Paper Secret Key
              </Label>
              <Input
                id="alpaca-secret-input"
                type="password"
                required
                value={apiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                placeholder="••••••••••••"
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-white"
              />
            </div>
            <div className="flex items-end">
              <Button
                id="save-alpaca-creds-btn"
                type="submit"
                disabled={busyAction === "creds"}
                className="h-8 w-full bg-sky-500 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                {busyAction === "creds" ? "Verifying…" : "Connect Paper Account"}
              </Button>
            </div>
          </form>
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="mt-3 flex items-start gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Account Summary Strip */}
      <section className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div className="terminal-panel rounded-md px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Paper Equity
          </p>
          <p className="num-mono mt-1 text-lg font-semibold text-slate-100">
            {account ? formatCurrency(account.equity, 2) : "—"}
          </p>
        </div>
        <div className="terminal-panel rounded-md px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Buying Power
          </p>
          <p className="num-mono mt-1 text-lg font-semibold text-sky-300">
            {account ? formatCurrency(account.buying_power, 2) : "—"}
          </p>
        </div>
        <div className="terminal-panel rounded-md px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Cash Balance
          </p>
          <p className="num-mono mt-1 text-lg font-semibold text-slate-200">
            {account ? formatCurrency(account.cash, 2) : "—"}
          </p>
        </div>
        <div className="terminal-panel rounded-md px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Day PnL
          </p>
          <p
            className={`num-mono mt-1 text-lg font-semibold ${
              !account
                ? "text-slate-300"
                : account.day_pnl >= 0
                ? "text-emerald-400"
                : "text-rose-400"
            }`}
          >
            {account
              ? `${formatSignedCurrency(account.day_pnl, 2)} (${formatPercent(account.day_pnl_pct, 2, true)})`
              : "—"}
          </p>
        </div>
      </section>

      {/* Strategy Bot Controls & Activity Log */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="terminal-panel space-y-4 rounded-md p-4 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-sky-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Automated Strategy Bot
              </h3>
            </div>
            <span
              className={`num-mono rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                bot?.running
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-700 bg-slate-800 text-slate-400"
              }`}
            >
              {bot?.running ? "Running" : "Stopped"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="paper-symbol-input" className="text-xs text-slate-300">
                Symbol
              </Label>
              <Input
                id="paper-symbol-input"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs font-semibold uppercase text-white"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="paper-timeframe-select" className="text-xs text-slate-300">
                Interval
              </Label>
              <Select
                value={timeframe}
                onValueChange={(v) => setTimeframe(v as "1d" | "1wk")}
              >
                <SelectTrigger
                  id="paper-timeframe-select"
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

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="paper-alloc-input" className="text-xs text-slate-300">
                Allocation (% Buying Power)
              </Label>
              <Input
                id="paper-alloc-input"
                type="number"
                min={1}
                max={100}
                value={allocationPct}
                onChange={(e) => setAllocationPct(Number(e.target.value))}
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="paper-poll-input" className="text-xs text-slate-300">
                Check Interval (sec)
              </Label>
              <Input
                id="paper-poll-input"
                type="number"
                min={10}
                max={86400}
                value={pollSeconds}
                onChange={(e) => setPollSeconds(Number(e.target.value))}
                className="num-mono h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="paper-strategy-select" className="text-xs text-slate-300">
              Strategy
            </Label>
            <Select value={strategyId} onValueChange={handleSelectStrategy}>
              <SelectTrigger
                id="paper-strategy-select"
                className="h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-slate-800 bg-[#111722] text-slate-100">
                {strategies.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs">
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {activeStrategy && (
            <div className="rounded border border-slate-800/90 bg-[#0B0E14]/70 p-3">
              <DynamicParamControls
                schema={activeStrategy.parameters}
                values={parameters}
                onChange={(name, val) =>
                  setParameters((prev) => ({ ...prev, [name]: val }))
                }
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button
              id="paper-toggle-bot-btn"
              type="button"
              disabled={!status?.configured || busyAction !== null}
              onClick={handleToggleBot}
              className={`h-9 text-xs font-semibold ${
                bot?.running
                  ? "bg-rose-500 text-white hover:bg-rose-400"
                  : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              }`}
            >
              {bot?.running ? (
                <>
                  <Square className="mr-1.5 h-3.5 w-3.5 fill-current" />
                  Stop Bot
                </>
              ) : (
                <>
                  <Play className="mr-1.5 h-3.5 w-3.5 fill-current" />
                  Start Auto-Trade
                </>
              )}
            </Button>

            <Button
              id="paper-step-btn"
              type="button"
              variant="outline"
              disabled={!status?.configured || busyAction !== null}
              onClick={handleStepNow}
              className="h-9 border-slate-700 bg-[#0B0E14] text-xs text-slate-200 hover:bg-slate-800"
            >
              <Zap className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
              Evaluate &amp; Trade Now
            </Button>
          </div>

          <Button
            type="button"
            variant="ghost"
            disabled={busyAction !== null}
            onClick={handleSaveConfig}
            className="h-7 w-full text-[11px] text-slate-400 hover:text-slate-100"
          >
            Save Bot Settings
          </Button>
        </section>

        {/* Right Column: Manual Order + Activity Log */}
        <section className="space-y-4 lg:col-span-7">
          <div className="terminal-panel rounded-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Quick Manual Paper Order ({symbol})
                </h3>
                <p className="text-[11px] text-slate-400">
                  Test paper order routing immediately on Alpaca Sandbox.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Order quantity"
                  type="number"
                  min={1}
                  value={manualQty}
                  onChange={(e) => setManualQty(Math.max(1, Number(e.target.value)))}
                  className="num-mono h-8 w-20 border-slate-800 bg-[#0B0E14] text-xs text-white"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={!status?.configured || busyAction !== null}
                  onClick={() => handleManualOrder("buy")}
                  className="h-8 bg-emerald-500 px-3 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Buy {manualQty} {symbol}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!status?.configured || busyAction !== null}
                  onClick={() => handleManualOrder("close")}
                  className="h-8 border-rose-500/40 bg-rose-500/10 px-3 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  Close {symbol}
                </Button>
              </div>
            </div>
          </div>

          <div className="terminal-panel rounded-md p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Bot Execution Log
              </h3>
              <span className="num-mono text-[11px] text-slate-400">
                Last Action: {bot?.last_action || "IDLE"}
              </span>
            </div>
            <div className="max-h-60 space-y-1.5 overflow-y-auto rounded border border-slate-800/80 bg-[#0B0E14] p-3 font-mono text-[11px]">
              {!bot?.logs.length ? (
                <p className="text-slate-500">
                  No bot activity yet. Configure parameters and click &ldquo;Evaluate &amp; Trade Now&rdquo; or &ldquo;Start Auto-Trade&rdquo;.
                </p>
              ) : (
                bot.logs.map((entry, idx) => (
                  <div key={`${entry.timestamp}-${idx}`} className="flex gap-2">
                    <span className="shrink-0 text-slate-500">{entry.timestamp}</span>
                    <span
                      className={
                        entry.level === "ORDER"
                          ? "font-semibold text-emerald-400"
                          : entry.level === "ERROR"
                          ? "font-semibold text-rose-400"
                          : "text-slate-300"
                      }
                    >
                      [{entry.level}] {entry.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Open Positions & Recent Orders */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="terminal-panel overflow-hidden rounded-md">
          <div className="border-b border-slate-800/90 bg-[#101621] px-4 py-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Open Paper Positions ({status?.positions.length ?? 0})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-[#0D121B]">
                <TableRow className="border-slate-800/80 hover:bg-transparent">
                  <TableHead className="text-[11px] uppercase text-slate-400">Symbol</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Qty</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Avg Entry</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Current</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Unrealized PnL</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!status?.positions.length ? (
                  <TableRow className="border-slate-800/60 hover:bg-transparent">
                    <TableCell colSpan={5} className="py-6 text-center text-xs text-slate-500">
                      No open paper positions.
                    </TableCell>
                  </TableRow>
                ) : (
                  status.positions.map((pos) => (
                    <TableRow key={pos.symbol} className="border-slate-800/60 text-xs">
                      <TableCell className="num-mono font-semibold text-sky-300">{pos.symbol}</TableCell>
                      <TableCell className="num-mono text-right text-slate-200">{formatNumber(pos.qty, 2)}</TableCell>
                      <TableCell className="num-mono text-right text-slate-200">${formatNumber(pos.avg_entry_price, 2)}</TableCell>
                      <TableCell className="num-mono text-right text-slate-200">${formatNumber(pos.current_price, 2)}</TableCell>
                      <TableCell
                        className={`num-mono text-right font-semibold ${
                          pos.unrealized_pl >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatSignedCurrency(pos.unrealized_pl, 2)} ({formatPercent(pos.unrealized_plpc, 2, true)})
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>

        <section className="terminal-panel overflow-hidden rounded-md">
          <div className="border-b border-slate-800/90 bg-[#101621] px-4 py-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Recent Paper Orders ({status?.orders.length ?? 0})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-[#0D121B]">
                <TableRow className="border-slate-800/80 hover:bg-transparent">
                  <TableHead className="text-[11px] uppercase text-slate-400">Symbol</TableHead>
                  <TableHead className="text-[11px] uppercase text-slate-400">Side</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Qty</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Fill Price</TableHead>
                  <TableHead className="text-right text-[11px] uppercase text-slate-400">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!status?.orders.length ? (
                  <TableRow className="border-slate-800/60 hover:bg-transparent">
                    <TableCell colSpan={5} className="py-6 text-center text-xs text-slate-500">
                      No paper orders submitted yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  status.orders.map((ord) => (
                    <TableRow key={ord.id} className="border-slate-800/60 text-xs">
                      <TableCell className="num-mono font-semibold text-slate-200">{ord.symbol}</TableCell>
                      <TableCell>
                        <span
                          className={`num-mono rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            ord.side === "BUY"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                          }`}
                        >
                          {ord.side}
                        </span>
                      </TableCell>
                      <TableCell className="num-mono text-right text-slate-200">{formatNumber(ord.qty, 2)}</TableCell>
                      <TableCell className="num-mono text-right text-slate-200">
                        {ord.filled_avg_price !== null ? `$${formatNumber(ord.filled_avg_price, 2)}` : "—"}
                      </TableCell>
                      <TableCell className="num-mono text-right uppercase text-slate-400">{ord.status}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>
    </div>
  );
}
