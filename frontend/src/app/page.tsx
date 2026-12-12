"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ControlSidebar,
  type SidebarFormState,
} from "@/components/terminal/ControlSidebar";
import { ChartWorkspace } from "@/components/terminal/ChartWorkspace";
import { KpiStrip } from "@/components/terminal/KpiStrip";
import { PaperTradingConsole } from "@/components/terminal/PaperTradingConsole";
import { TopBar } from "@/components/terminal/TopBar";
import { TradeBlotter } from "@/components/terminal/TradeBlotter";
import { executeBacktest, fetchHealth, fetchStrategies } from "@/lib/api";
import type {
  BacktestResponse,
  HealthResponse,
  StrategySchema,
  TradeLogEntry,
} from "@/types/backtest";

const DEFAULT_END_DATE = "2025-12-31";
const DEFAULT_START_DATE = "2022-01-01";

function buildDefaultParams(
  strategy: StrategySchema
): Record<string, number | string> {
  const defaults: Record<string, number | string> = {};
  for (const param of strategy.parameters) {
    defaults[param.name] = param.default;
  }
  return defaults;
}

export default function QuantTerminalPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);
  const [strategies, setStrategies] = useState<StrategySchema[]>([]);

  const [form, setForm] = useState<SidebarFormState>({
    symbol: "SPY",
    timeframe: "1d",
    startDate: DEFAULT_START_DATE,
    endDate: DEFAULT_END_DATE,
    initialCapital: 100000,
    commissionBps: 5,
    slippageBps: 5,
    riskFreeRatePct: 4.0,
    executionPrice: "open",
    strategyId: "",
    parameters: {},
  });

  const [result, setResult] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [focusedTrade, setFocusedTrade] = useState<TradeLogEntry | null>(null);
  const [activeTab, setActiveTab] = useState<"backtest" | "paper">("backtest");

  const initialRunDone = useRef<boolean>(false);

  const runSimulation = useCallback(async (currentForm: SidebarFormState) => {
    if (!currentForm.strategyId) return;
    setLoading(true);
    setError(null);
    setFocusedTrade(null);

    try {
      const response = await executeBacktest({
        symbol: currentForm.symbol.trim().toUpperCase(),
        timeframe: currentForm.timeframe,
        start_date: currentForm.startDate,
        end_date: currentForm.endDate,
        initial_capital: currentForm.initialCapital,
        commission_bps: currentForm.commissionBps,
        slippage_bps: currentForm.slippageBps,
        risk_free_rate: currentForm.riskFreeRatePct / 100.0,
        execution_price: currentForm.executionPrice,
        strategy_id: currentForm.strategyId,
        parameters: currentForm.parameters,
      });
      setResult(response);
      setMobileSidebarOpen(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to execute backtest."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Hydrate health & dynamic strategy schemas on mount, then execute default SPY backtest
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const h = await fetchHealth();
        if (active) {
          setHealth(h);
          setHealthError(false);
        }
      } catch {
        if (active) setHealthError(true);
      }

      try {
        const stratRes = await fetchStrategies();
        if (!active) return;
        setStrategies(stratRes.strategies);
        const first = stratRes.strategies[0];
        if (first) {
          const initialForm: SidebarFormState = {
            symbol: "SPY",
            timeframe: "1d",
            startDate: DEFAULT_START_DATE,
            endDate: DEFAULT_END_DATE,
            initialCapital: 100000,
            commissionBps: 5,
            slippageBps: 5,
            riskFreeRatePct: 4.0,
            executionPrice: "open",
            strategyId: first.id,
            parameters: buildDefaultParams(first),
          };
          setForm(initialForm);
          if (!initialRunDone.current) {
            initialRunDone.current = true;
            await runSimulation(initialForm);
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load strategies from backend API."
          );
        }
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [runSimulation]);

  const handleUpdateField = <K extends keyof SidebarFormState>(
    key: K,
    value: SidebarFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectStrategy = (strategyId: string) => {
    const selected = strategies.find((s) => s.id === strategyId);
    if (!selected) return;
    setForm((prev) => ({
      ...prev,
      strategyId,
      parameters: buildDefaultParams(selected),
    }));
  };

  const handleUpdateParam = (name: string, value: number | string) => {
    setForm((prev) => ({
      ...prev,
      parameters: { ...prev.parameters, [name]: value },
    }));
  };

  const handleApplyDatePreset = (years: number) => {
    const end = new Date(`${form.endDate}T00:00:00Z`);
    if (Number.isNaN(end.getTime())) return;
    const start = new Date(end);
    start.setUTCFullYear(start.getUTCFullYear() - years);
    setForm((prev) => ({
      ...prev,
      startDate: start.toISOString().slice(0, 10),
    }));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0E14]">
      <TopBar
        health={health}
        healthError={healthError}
        meta={result?.meta ?? null}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onToggleMobileSidebar={() => setMobileSidebarOpen((v) => !v)}
      />

      {activeTab === "paper" ? (
        <main className="flex-1">
          <PaperTradingConsole strategies={strategies} />
        </main>
      ) : (
        <div className="flex flex-1">
          <ControlSidebar
            form={form}
            strategies={strategies}
            loading={loading}
            error={error}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
            onUpdateField={handleUpdateField}
            onSelectStrategy={handleSelectStrategy}
            onUpdateParam={handleUpdateParam}
            onApplyDatePreset={handleApplyDatePreset}
            onRunBacktest={() => runSimulation(form)}
          />

          <main className="min-w-0 flex-1 space-y-4 p-4">
            <KpiStrip metrics={result?.metrics ?? null} loading={loading} />

            <ChartWorkspace
              data={result}
              loading={loading}
              focusedTrade={focusedTrade}
            />

            <TradeBlotter
              trades={result?.trades ?? []}
              symbol={result?.meta.symbol ?? form.symbol}
              strategyId={result?.meta.strategy_id ?? form.strategyId}
              selectedTradeId={focusedTrade?.trade_id ?? null}
              onSelectTrade={(trade) => setFocusedTrade(trade)}
            />
          </main>
        </div>
      )}
    </div>
  );
}
