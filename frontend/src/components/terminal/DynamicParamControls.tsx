"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import type { ParameterSchema } from "@/types/backtest";

interface DynamicParamControlsProps {
  schema: ParameterSchema[];
  values: Record<string, number | string>;
  onChange: (name: string, value: number | string) => void;
}

export function DynamicParamControls({
  schema,
  values,
  onChange,
}: DynamicParamControlsProps) {
  if (!schema.length) {
    return (
      <p className="text-xs text-slate-500">
        No configurable parameters for this strategy.
      </p>
    );
  }

  return (
    <div className="space-y-3.5">
      {schema.map((param) => {
        const currentVal = values[param.name] ?? param.default;

        if (param.type === "select" && param.options) {
          return (
            <div key={param.name} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor={`param-${param.name}`}
                  className="text-xs font-medium text-slate-300"
                >
                  {param.label}
                </Label>
                <span className="num-mono text-[11px] text-sky-400">
                  {String(currentVal)}
                </span>
              </div>
              <Select
                value={String(currentVal)}
                onValueChange={(val) => onChange(param.name, val)}
              >
                <SelectTrigger
                  id={`param-${param.name}`}
                  className="h-8 border-slate-800 bg-[#0B0E14] text-xs text-slate-100"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-slate-800 bg-[#111722] text-slate-100">
                  {param.options.map((opt) => (
                    <SelectItem
                      key={opt}
                      value={opt}
                      className="text-xs focus:bg-slate-800 focus:text-white"
                    >
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {param.description && (
                <p className="text-[11px] leading-snug text-slate-500">
                  {param.description}
                </p>
              )}
            </div>
          );
        }

        const numericVal =
          typeof currentVal === "number" ? currentVal : Number(currentVal);
        const min = param.min ?? 0;
        const max = param.max ?? 100;
        const step = param.step ?? 1;

        return (
          <div key={param.name} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label
                htmlFor={`param-${param.name}`}
                className="text-xs font-medium text-slate-300"
              >
                {param.label}
              </Label>
              <Input
                id={`param-${param.name}`}
                type="number"
                min={min}
                max={max}
                step={step}
                value={Number.isNaN(numericVal) ? "" : numericVal}
                onChange={(e) => {
                  const parsed =
                    param.type === "int"
                      ? parseInt(e.target.value, 10)
                      : parseFloat(e.target.value);
                  if (!Number.isNaN(parsed)) {
                    onChange(param.name, parsed);
                  }
                }}
                className="num-mono h-7 w-20 border-slate-800 bg-[#0B0E14] px-2 text-right text-xs text-sky-300"
              />
            </div>
            <Slider
              id={`slider-${param.name}`}
              min={min}
              max={max}
              step={step}
              value={[
                Math.min(max, Math.max(min, Number.isNaN(numericVal) ? min : numericVal)),
              ]}
              onValueChange={([v]) => onChange(param.name, v)}
              className="py-0.5"
            />
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span className="num-mono">{min}</span>
              <span className="truncate px-2 text-slate-500">
                {param.description}
              </span>
              <span className="num-mono">{max}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
