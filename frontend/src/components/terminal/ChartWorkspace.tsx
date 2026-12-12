"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type LogicalRange,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { RotateCcw } from "lucide-react";
import {
  formatCompactVolume,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "@/lib/format";
import type { BacktestResponse, TradeLogEntry } from "@/types/backtest";

interface ChartWorkspaceProps {
  data: BacktestResponse | null;
  loading: boolean;
  focusedTrade: TradeLogEntry | null;
}

interface HoverSnapshot {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  strategyEquity?: number;
  benchmarkEquity?: number;
  strategyDrawdown?: number;
  benchmarkDrawdown?: number;
  indicators: Array<{ id: string; label: string; color: string; value: number }>;
}

function toChartTime(timeStr: string): Time {
  if (timeStr.length === 10) {
    return timeStr as Time;
  }
  return Math.floor(Date.parse(`${timeStr}Z`) / 1000) as UTCTimestamp;
}

function timeToKey(t: Time): string {
  if (typeof t === "string") return t;
  if (typeof t === "number") {
    return new Date(t * 1000).toISOString().slice(0, 19);
  }
  const mm = String(t.month).padStart(2, "0");
  const dd = String(t.day).padStart(2, "0");
  return `${t.year}-${mm}-${dd}`;
}

const BASE_CHART_OPTIONS = {
  layout: {
    background: { type: ColorType.Solid, color: "#0D1119" },
    textColor: "#8A99B0",
    fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
    fontSize: 11,
    attributionLogo: false,
  },
  grid: {
    vertLines: { color: "rgba(30, 41, 59, 0.5)" },
    horzLines: { color: "rgba(30, 41, 59, 0.5)" },
  },
  crosshair: {
    mode: CrosshairMode.Normal,
    vertLine: {
      color: "rgba(148, 163, 184, 0.4)",
      labelBackgroundColor: "#1E293B",
    },
    horzLine: {
      color: "rgba(148, 163, 184, 0.35)",
      labelBackgroundColor: "#1E293B",
    },
  },
  rightPriceScale: {
    borderColor: "#1E293B",
    minimumWidth: 74,
  },
  timeScale: {
    borderColor: "#1E293B",
    timeVisible: true,
    secondsVisible: false,
    rightOffset: 6,
  },
  handleScroll: {
    mouseWheel: true,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false,
  },
  handleScale: {
    axisPressedMouseMove: true,
    mouseWheel: true,
    pinch: true,
  },
};

export function ChartWorkspace({
  data,
  loading,
  focusedTrade,
}: ChartWorkspaceProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const priceContainerRef = useRef<HTMLDivElement | null>(null);
  const oscillatorContainerRef = useRef<HTMLDivElement | null>(null);
  const equityContainerRef = useRef<HTMLDivElement | null>(null);
  const drawdownContainerRef = useRef<HTMLDivElement | null>(null);

  const chartsRef = useRef<IChartApi[]>([]);
  const timeIndexMapRef = useRef<Map<string, number>>(new Map());

  const [hoverState, setHoverState] = useState<{
    data: BacktestResponse;
    snapshot: HoverSnapshot;
  } | null>(null);

  const priceIndicators = useMemo(
    () => (data ? data.indicators.filter((i) => i.pane === "price") : []),
    [data]
  );

  const oscillatorIndicators = useMemo(
    () => (data ? data.indicators.filter((i) => i.pane === "oscillator") : []),
    [data]
  );

  const latestSnapshot = useMemo<HoverSnapshot | null>(() => {
    if (!data || !data.ohlcv.length) return null;
    const lastIdx = data.ohlcv.length - 1;
    const lastBar = data.ohlcv[lastIdx];
    const lastEq = data.equity_curve[lastIdx];
    const lastDd = data.drawdown_series[lastIdx];
    const inds = data.indicators
      .map((ind) => {
        const lastPt = ind.values[ind.values.length - 1];
        return lastPt
          ? {
              id: ind.id,
              label: ind.label,
              color: ind.color,
              value: lastPt.value,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      time: lastBar.time,
      open: lastBar.open,
      high: lastBar.high,
      low: lastBar.low,
      close: lastBar.close,
      volume: lastBar.volume,
      strategyEquity: lastEq?.strategy_equity,
      benchmarkEquity: lastEq?.benchmark_equity,
      strategyDrawdown: lastDd?.strategy_drawdown_pct,
      benchmarkDrawdown: lastDd?.benchmark_drawdown_pct,
      indicators: inds,
    };
  }, [data]);

  const activeLegend =
    (hoverState && hoverState.data === data ? hoverState.snapshot : null) ??
    latestSnapshot;

  useEffect(() => {
    if (
      !data ||
      !data.ohlcv.length ||
      !priceContainerRef.current ||
      !equityContainerRef.current ||
      !drawdownContainerRef.current
    ) {
      return;
    }

    const width = priceContainerRef.current.clientWidth || 800;

    // Build fast O(1) lookup maps for synchronized crosshair & legend updates
    const barByTime = new Map<string, (typeof data.ohlcv)[number]>();
    const eqByTime = new Map<string, (typeof data.equity_curve)[number]>();
    const ddByTime = new Map<string, (typeof data.drawdown_series)[number]>();
    const idxMap = new Map<string, number>();

    data.ohlcv.forEach((b, idx) => {
      barByTime.set(b.time, b);
      idxMap.set(b.time, idx);
    });
    data.equity_curve.forEach((e) => eqByTime.set(e.time, e));
    data.drawdown_series.forEach((d) => ddByTime.set(d.time, d));
    timeIndexMapRef.current = idxMap;

    const indMaps = data.indicators.map((ind) => {
      const m = new Map<string, number>();
      ind.values.forEach((pt) => m.set(pt.time, pt.value));
      return { id: ind.id, label: ind.label, color: ind.color, map: m };
    });

    // 1. Primary Candlestick + Indicators + Trade Markers Chart
    const priceChart = createChart(priceContainerRef.current, {
      ...BASE_CHART_OPTIONS,
      width,
      height: 360,
      timeScale: {
        ...BASE_CHART_OPTIONS.timeScale,
        visible: false,
      },
    });

    const candleSeries = priceChart.addSeries(CandlestickSeries, {
      upColor: "#10B981",
      downColor: "#F43F5E",
      borderUpColor: "#10B981",
      borderDownColor: "#F43F5E",
      wickUpColor: "#10B981",
      wickDownColor: "#F43F5E",
    });

    candleSeries.setData(
      data.ohlcv.map((b) => ({
        time: toChartTime(b.time),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    if (data.markers.length > 0) {
      const formattedMarkers: SeriesMarker<Time>[] = data.markers.map((m) => ({
        time: toChartTime(m.time),
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: m.text,
      }));
      createSeriesMarkers(candleSeries, formattedMarkers);
    }

    for (const ind of priceIndicators) {
      const lineSeries = priceChart.addSeries(LineSeries, {
        color: ind.color,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
        title: ind.label,
      });
      lineSeries.setData(
        ind.values.map((pt) => ({
          time: toChartTime(pt.time),
          value: pt.value,
        }))
      );
    }

    // 2. Optional Oscillator Pane (e.g., RSI)
    let oscChart: IChartApi | null = null;
    let oscPrimarySeries: ISeriesApi<"Line"> | null = null;
    let oscValueMap: Map<string, number> | null = null;

    if (oscillatorIndicators.length > 0 && oscillatorContainerRef.current) {
      oscChart = createChart(oscillatorContainerRef.current, {
        ...BASE_CHART_OPTIONS,
        width,
        height: 130,
        timeScale: {
          ...BASE_CHART_OPTIONS.timeScale,
          visible: false,
        },
      });

      for (let idx = 0; idx < oscillatorIndicators.length; idx++) {
        const ind = oscillatorIndicators[idx];
        const s = oscChart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          title: ind.label,
        });
        s.setData(
          ind.values.map((pt) => ({
            time: toChartTime(pt.time),
            value: pt.value,
          }))
        );
        for (const ref of ind.reference_lines) {
          s.createPriceLine({
            price: ref.value,
            color: ref.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: ref.label,
          });
        }
        if (idx === 0) {
          oscPrimarySeries = s;
          oscValueMap = new Map(ind.values.map((pt) => [pt.time, pt.value]));
        }
      }
    }

    // 3. Synchronized Equity Curve Pane (Strategy vs. Buy-and-Hold Benchmark)
    const equityChart = createChart(equityContainerRef.current, {
      ...BASE_CHART_OPTIONS,
      width,
      height: 185,
      timeScale: {
        ...BASE_CHART_OPTIONS.timeScale,
        visible: false,
      },
      localization: {
        priceFormatter: (p: number) =>
          p >= 1000 ? `$${(p / 1000).toFixed(1)}k` : `$${p.toFixed(0)}`,
      },
    });

    const strategyEquitySeries = equityChart.addSeries(AreaSeries, {
      lineColor: "#38BDF8",
      topColor: "rgba(56, 189, 248, 0.24)",
      bottomColor: "rgba(56, 189, 248, 0.01)",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      title: "Strategy",
    });

    const benchmarkEquitySeries = equityChart.addSeries(LineSeries, {
      color: "#64748B",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: true,
      title: "Buy & Hold",
    });

    strategyEquitySeries.setData(
      data.equity_curve.map((pt) => ({
        time: toChartTime(pt.time),
        value: pt.strategy_equity,
      }))
    );
    benchmarkEquitySeries.setData(
      data.equity_curve.map((pt) => ({
        time: toChartTime(pt.time),
        value: pt.benchmark_equity,
      }))
    );

    // 4. Synchronized Underwater Drawdown Pane
    const drawdownChart = createChart(drawdownContainerRef.current, {
      ...BASE_CHART_OPTIONS,
      width,
      height: 140,
      timeScale: {
        ...BASE_CHART_OPTIONS.timeScale,
        visible: true,
      },
      localization: {
        priceFormatter: (p: number) => `${p.toFixed(1)}%`,
      },
    });

    const strategyDdSeries = drawdownChart.addSeries(AreaSeries, {
      lineColor: "#F43F5E",
      topColor: "rgba(244, 63, 94, 0.02)",
      bottomColor: "rgba(244, 63, 94, 0.30)",
      invertFilledArea: true,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      title: "Strat DD",
    });

    const benchmarkDdSeries = drawdownChart.addSeries(LineSeries, {
      color: "#475569",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    strategyDdSeries.setData(
      data.drawdown_series.map((pt) => ({
        time: toChartTime(pt.time),
        value: pt.strategy_drawdown_pct,
      }))
    );
    benchmarkDdSeries.setData(
      data.drawdown_series.map((pt) => ({
        time: toChartTime(pt.time),
        value: pt.benchmark_drawdown_pct,
      }))
    );

    // Register all active charts for bidirectional range + crosshair sync
    type SyncEntry = {
      chart: IChartApi;
      series: ISeriesApi<"Candlestick"> | ISeriesApi<"Line"> | ISeriesApi<"Area">;
      getPrice: (tKey: string) => number | undefined;
    };

    const syncEntries: SyncEntry[] = [
      {
        chart: priceChart,
        series: candleSeries,
        getPrice: (tKey) => barByTime.get(tKey)?.close,
      },
    ];

    if (oscChart && oscPrimarySeries && oscValueMap) {
      const m = oscValueMap;
      syncEntries.push({
        chart: oscChart,
        series: oscPrimarySeries,
        getPrice: (tKey) => m.get(tKey),
      });
    }

    syncEntries.push(
      {
        chart: equityChart,
        series: strategyEquitySeries,
        getPrice: (tKey) => eqByTime.get(tKey)?.strategy_equity,
      },
      {
        chart: drawdownChart,
        series: strategyDdSeries,
        getPrice: (tKey) => ddByTime.get(tKey)?.strategy_drawdown_pct,
      }
    );

    chartsRef.current = syncEntries.map((e) => e.chart);

    let isSyncingRange = false;
    let isSyncingCrosshair = false;

    const handleRangeSync = (source: IChartApi, range: LogicalRange | null) => {
      if (isSyncingRange || !range) return;
      isSyncingRange = true;
      try {
        for (const entry of syncEntries) {
          if (entry.chart !== source) {
            entry.chart.timeScale().setVisibleLogicalRange(range);
          }
        }
      } finally {
        isSyncingRange = false;
      }
    };

    syncEntries.forEach((sourceEntry) => {
      sourceEntry.chart
        .timeScale()
        .subscribeVisibleLogicalRangeChange((range) =>
          handleRangeSync(sourceEntry.chart, range)
        );

      sourceEntry.chart.subscribeCrosshairMove((param) => {
        if (isSyncingCrosshair) return;
        isSyncingCrosshair = true;
        try {
          if (!param.time || !param.point || param.point.x < 0) {
            setHoverState(null);
            for (const other of syncEntries) {
              if (other.chart !== sourceEntry.chart) {
                other.chart.clearCrosshairPosition();
              }
            }
            return;
          }

          const tKey = timeToKey(param.time);
          const bar = barByTime.get(tKey);
          const eq = eqByTime.get(tKey);
          const dd = ddByTime.get(tKey);

          if (bar) {
            const inds = indMaps
              .map((im) => {
                const v = im.map.get(tKey);
                return v !== undefined
                  ? { id: im.id, label: im.label, color: im.color, value: v }
                  : null;
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);

            setHoverState({
              data,
              snapshot: {
                time: bar.time,
                open: bar.open,
                high: bar.high,
                low: bar.low,
                close: bar.close,
                volume: bar.volume,
                strategyEquity: eq?.strategy_equity,
                benchmarkEquity: eq?.benchmark_equity,
                strategyDrawdown: dd?.strategy_drawdown_pct,
                benchmarkDrawdown: dd?.benchmark_drawdown_pct,
                indicators: inds,
              },
            });
          }

          for (const other of syncEntries) {
            if (other.chart !== sourceEntry.chart) {
              const priceVal = other.getPrice(tKey);
              if (priceVal !== undefined && Number.isFinite(priceVal)) {
                other.chart.setCrosshairPosition(
                  priceVal,
                  param.time,
                  other.series
                );
              }
            }
          }
        } finally {
          isSyncingCrosshair = false;
        }
      });
    });

    // Fit full time horizon with subtle left/right padding so edge trade markers never clip
    const paddedRange: LogicalRange = {
      from: -18 as Logical,
      to: (data.ohlcv.length + 10) as Logical,
    };
    priceChart.timeScale().setVisibleLogicalRange(paddedRange);
    handleRangeSync(priceChart, paddedRange);

    // ResizeObserver for crisp fluid canvas resizing
    const observer = new ResizeObserver((entries) => {
      const nextWidth = Math.floor(entries[0]?.contentRect.width || 0);
      if (nextWidth > 0) {
        for (const entry of syncEntries) {
          entry.chart.applyOptions({ width: nextWidth });
        }
      }
    });
    if (wrapperRef.current) {
      observer.observe(wrapperRef.current);
    }

    return () => {
      observer.disconnect();
      chartsRef.current = [];
      for (const entry of syncEntries) {
        entry.chart.remove();
      }
    };
  }, [data, priceIndicators, oscillatorIndicators]);

  // Zoom chart smoothly around a selected trade row from the Trade Blotter
  useEffect(() => {
    if (!focusedTrade || !chartsRef.current.length) return;
    const startIdx = timeIndexMapRef.current.get(focusedTrade.entry_date);
    const endIdx = timeIndexMapRef.current.get(focusedTrade.exit_date);
    if (startIdx === undefined) return;
    const pad = Math.max(12, Math.round((focusedTrade.holding_bars || 10) * 0.4));
    const from = Math.max(-12, startIdx - pad);
    const to = (endIdx ?? startIdx) + pad;
    chartsRef.current[0].timeScale().setVisibleLogicalRange({ from, to });
  }, [focusedTrade]);

  const handleResetZoom = () => {
    if (!chartsRef.current.length || !data) return;
    chartsRef.current[0].timeScale().setVisibleLogicalRange({
      from: -18,
      to: data.ohlcv.length + 10,
    });
  };

  if (!data) {
    return (
      <section className="terminal-panel flex h-[620px] items-center justify-center rounded-md">
        <div className="text-center">
          <p className="text-sm font-medium text-slate-300">
            {loading
              ? "Running backtest & rendering charts…"
              : "Configure parameters on the left and run a backtest."}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Synchronized candlesticks, strategy overlays, equity curve & underwater drawdown
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={wrapperRef}
      aria-label="Synchronized Charting Workspace"
      className={`terminal-panel overflow-hidden rounded-md transition-opacity ${
        loading ? "opacity-65" : "opacity-100"
      }`}
    >
      {/* Pane 1 Header: Live OHLCV + Indicator Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#101621] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="num-mono font-semibold text-slate-100">
            {data.meta.symbol} · {data.meta.strategy_name}
          </span>

          {activeLegend && (
            <div className="num-mono flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
              <span className="text-slate-300">{activeLegend.time}</span>
              <span>
                O <strong className="font-medium text-slate-200">{formatNumber(activeLegend.open, 2)}</strong>
              </span>
              <span>
                H <strong className="font-medium text-emerald-400">{formatNumber(activeLegend.high, 2)}</strong>
              </span>
              <span>
                L <strong className="font-medium text-rose-400">{formatNumber(activeLegend.low, 2)}</strong>
              </span>
              <span>
                C <strong className="font-medium text-slate-100">{formatNumber(activeLegend.close, 2)}</strong>
              </span>
              <span>
                Vol <strong className="font-medium text-slate-300">{formatCompactVolume(activeLegend.volume)}</strong>
              </span>
              {activeLegend.indicators.map((ind) => (
                <span key={ind.id} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: ind.color }}
                  />
                  <span>{ind.label}:</span>
                  <strong className="font-medium text-slate-100">
                    {formatNumber(ind.value, 2)}
                  </strong>
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          id="reset-zoom-button"
          type="button"
          onClick={handleResetZoom}
          className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#0B0E14] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Fit Range
        </button>
      </div>

      {/* Pane 1 Canvas: Candlesticks + Overlays + Buy/Sell Markers */}
      <div
        id="price-chart-container"
        ref={priceContainerRef}
        className="w-full"
      />

      {/* Conditional Oscillator Sub-Pane (RSI) */}
      {oscillatorIndicators.length > 0 && (
        <div className="border-t border-slate-800/90">
          <div className="flex items-center justify-between bg-[#0F141E] px-3.5 py-1 text-[11px]">
            <span className="font-semibold uppercase tracking-wider text-slate-400">
              Oscillator · {oscillatorIndicators.map((i) => i.label).join(", ")}
            </span>
            <div className="num-mono flex items-center gap-3 text-slate-400">
              {oscillatorIndicators[0]?.reference_lines.map((ref) => (
                <span key={ref.label} style={{ color: ref.color }}>
                  {ref.label}
                </span>
              ))}
            </div>
          </div>
          <div
            id="oscillator-chart-container"
            ref={oscillatorContainerRef}
            className="w-full"
          />
        </div>
      )}

      {/* Pane 2: Synchronized Equity Curve vs. Buy-and-Hold */}
      <div className="border-t border-slate-800/90">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F141E] px-3.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-3">
            <span className="font-semibold uppercase tracking-wider text-slate-400">
              Equity Curve
            </span>
            <span className="inline-flex items-center gap-1.5 text-sky-300">
              <span className="h-0.5 w-3 bg-sky-400" />
              Strategy
              {activeLegend?.strategyEquity !== undefined && (
                <strong className="num-mono font-semibold text-slate-100">
                  {formatCurrency(activeLegend.strategyEquity, 2)}
                </strong>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="h-0.5 w-3 border-t border-dashed border-slate-400" />
              Buy &amp; Hold
              {activeLegend?.benchmarkEquity !== undefined && (
                <strong className="num-mono font-medium text-slate-300">
                  {formatCurrency(activeLegend.benchmarkEquity, 2)}
                </strong>
              )}
            </span>
          </div>
        </div>
        <div
          id="equity-chart-container"
          ref={equityContainerRef}
          className="w-full"
        />
      </div>

      {/* Pane 3: Synchronized Underwater Drawdown */}
      <div className="border-t border-slate-800/90">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F141E] px-3.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-3">
            <span className="font-semibold uppercase tracking-wider text-slate-400">
              Underwater Drawdown
            </span>
            <span className="inline-flex items-center gap-1.5 text-rose-400">
              <span className="h-0.5 w-3 bg-rose-500" />
              Strategy
              {activeLegend?.strategyDrawdown !== undefined && (
                <strong className="num-mono font-semibold text-rose-300">
                  {formatPercent(activeLegend.strategyDrawdown, 2)}
                </strong>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="h-0.5 w-3 border-t border-dashed border-slate-500" />
              Buy &amp; Hold
              {activeLegend?.benchmarkDrawdown !== undefined && (
                <strong className="num-mono font-medium text-slate-300">
                  {formatPercent(activeLegend.benchmarkDrawdown, 2)}
                </strong>
              )}
            </span>
          </div>
          <span className="text-[10px] text-slate-500">
            Scroll to zoom · Drag to pan · Synchronized across panes
          </span>
        </div>
        <div
          id="drawdown-chart-container"
          ref={drawdownContainerRef}
          className="w-full"
        />
      </div>
    </section>
  );
}
