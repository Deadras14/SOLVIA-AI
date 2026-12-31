import React, { useCallback, useState } from "react";
import { selectClass, inputClass } from "./form-ui";
import { useBizT } from "@/lib/business/i18n";
import { cn } from "@/lib/utilities/cn";

export type BizRangeChoice =
  | "today"
  | "this_week"
  | "this_month"
  | "last_month"
  | "this_year"
  | "all"
  | "custom";

export interface AppliedBizRange {
  preset: BizRangeChoice;
  from?: string;
  to?: string;
}

const RANGE_LABELS: Record<BizRangeChoice, string> = {
  today: "Today",
  this_week: "This week",
  this_month: "This month",
  last_month: "Last month",
  this_year: "This year",
  all: "All dates",
  custom: "Custom range",
};

function isIsoDate(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/**
 * Shared date-range state for Business Desk lists/reports. Presets apply
 * immediately; the custom range only applies after a valid From/To pair is
 * confirmed so half-typed dates never trigger empty queries.
 */
export function useBizRange(initial: BizRangeChoice = "this_month", options: { allowAll?: boolean } = {}) {
  const allowAll = options.allowAll ?? true;
  const { bt } = useBizT();
  const [choice, setChoice] = useState<BizRangeChoice>(initial);
  const [applied, setApplied] = useState<AppliedBizRange>({ preset: initial });
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const optionsList: BizRangeChoice[] = [
    "today",
    "this_week",
    "this_month",
    "last_month",
    "this_year",
    ...(allowAll ? (["all"] as BizRangeChoice[]) : []),
    "custom",
  ];

  const choosePreset = useCallback(
    (next: BizRangeChoice) => {
      setChoice(next);
      setError(null);
      if (next !== "custom") {
        setApplied({ preset: next });
        setTick((t) => t + 1);
      }
    },
    []
  );

  const applyCustom = useCallback(() => {
    const from = fromInput.trim();
    const to = toInput.trim();
    if (!isIsoDate(from) || !isIsoDate(to)) {
      setError(bt("Choose both a start and end date."));
      return;
    }
    if (from > to) {
      setError(bt("The start date must be on or before the end date."));
      return;
    }
    setError(null);
    setApplied({ preset: "custom", from, to });
    setTick((t) => t + 1);
  }, [fromInput, toInput, bt]);

  const reset = useCallback(() => {
    setChoice(initial);
    setApplied({ preset: initial });
    setFromInput("");
    setToInput("");
    setError(null);
    setTick((t) => t + 1);
  }, [initial]);

  const params = {
    preset: applied.preset,
    from: applied.preset === "custom" ? applied.from : undefined,
    to: applied.preset === "custom" ? applied.to : undefined,
  };

  return {
    choice,
    applied,
    fromInput,
    setFromInput,
    toInput,
    setToInput,
    error,
    optionsList,
    choosePreset,
    applyCustom,
    reset,
    params,
    /** Increments whenever the applied range actually changes. */
    rangeKey: `${applied.preset}:${applied.from ?? ""}:${applied.to ?? ""}:${tick}`,
  };
}

export type BizRangeState = ReturnType<typeof useBizRange>;

export function DateRangeControl({
  range,
  className,
  compact = false,
}: {
  range: BizRangeState;
  className?: string;
  compact?: boolean;
}) {
  const { bt } = useBizT();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className={cn("flex flex-col gap-2", compact ? "sm:flex-row sm:items-center" : "sm:flex-row sm:flex-wrap sm:items-center")}>
        <select
          value={range.choice}
          onChange={(e) => range.choosePreset(e.target.value as BizRangeChoice)}
          aria-label={bt("Date range")}
          className={cn(selectClass, compact ? "sm:w-36" : "sm:w-40")}
        >
          {range.optionsList.map((o) => (
            <option key={o} value={o}>
              {bt(RANGE_LABELS[o])}
            </option>
          ))}
        </select>
        {range.choice === "custom" && (
          <>
            <input
              type="date"
              value={range.fromInput}
              max="2100-12-31"
              onChange={(e) => range.setFromInput(e.target.value)}
              aria-label={bt("From")}
              className={cn(inputClass, "sm:w-40")}
            />
            <span className="hidden text-xs text-[#777780] sm:inline">–</span>
            <input
              type="date"
              value={range.toInput}
              max="2100-12-31"
              onChange={(e) => range.setToInput(e.target.value)}
              aria-label={bt("To")}
              className={cn(inputClass, "sm:w-40")}
            />
            <button
              type="button"
              onClick={range.applyCustom}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#101014] px-4 text-xs font-semibold text-[#B6F184] transition-colors hover:bg-[#1B1B22]"
            >
              {bt("Apply range")}
            </button>
          </>
        )}
      </div>
      {range.error && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {range.error}
        </p>
      )}
      {range.choice === "custom" && !range.error && range.applied.preset === "custom" && (
        <p className="text-[11px] text-[#777780]">
          {bt("Showing")}: {range.applied.from} – {range.applied.to}
        </p>
      )}
    </div>
  );
}
