import React from "react";
import { cn } from "@/lib/utilities/cn";

export interface ChartDatum {
  label: string;
  hint?: string;
  valueMinor: number;
  secondaryMinor?: number;
}

function niceMax(maxMinor: number): number {
  if (maxMinor <= 0) return 100; // ₱1.00 baseline so empty charts still render an axis
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxMinor)));
  const scaled = maxMinor / magnitude;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * magnitude;
}

function formatAxisMinor(minor: number): string {
  const pesos = minor / 100;
  if (pesos >= 1_000_000) return `₱${(pesos / 1_000_000).toFixed(1)}M`;
  if (pesos >= 1_000) return `₱${(pesos / 1_000).toFixed(pesos >= 10_000 ? 0 : 1)}k`;
  return `₱${pesos.toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
}

function labelStride(count: number, maxLabels: number): number {
  if (count <= maxLabels) return 1;
  return Math.ceil(count / maxLabels);
}

export function BarChart({
  data,
  height = 220,
  color = "#B6F184",
  formatValue,
  ariaLabel,
  secondaryColor = "#101014",
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
  formatValue?: (minor: number) => string;
  ariaLabel: string;
  secondaryColor?: string;
}) {
  const W = 680;
  const H = height;
  const pad = { top: 16, right: 12, bottom: 34, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const dataMax = Math.max(0, ...data.map((d) => Math.max(d.valueMinor, d.secondaryMinor ?? 0)));
  const max = niceMax(dataMax);
  const n = Math.max(1, data.length);
  const slot = plotW / n;
  const barW = Math.max(3, Math.min(34, slot * 0.62));
  const stride = labelStride(data.length, 7);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const val = formatValue ?? formatAxisMinor;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
      >
        {ticks.map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={y}
                y2={y}
                stroke="#E8E8E3"
                strokeDasharray={t === 0 ? undefined : "3 4"}
                strokeWidth={1}
              />
              <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize={10} fill="#777780">
                {formatAxisMinor(max * t)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const xCenter = pad.left + slot * i + slot / 2;
          const hasSecondary = d.secondaryMinor !== undefined;
          const bw = hasSecondary ? Math.max(3, barW / 2 - 1.5) : barW;
          const h1 = Math.max(d.valueMinor > 0 ? 2 : 0, (d.valueMinor / max) * plotH);
          const h2 = hasSecondary ? Math.max((d.secondaryMinor ?? 0) > 0 ? 2 : 0, ((d.secondaryMinor ?? 0) / max) * plotH) : 0;
          const showLabel = i % stride === 0 || i === data.length - 1;
          const tooltip = `${d.label}${d.hint ? ` · ${d.hint}` : ""}: ${val(d.valueMinor)}${hasSecondary ? ` vs ${val(d.secondaryMinor ?? 0)}` : ""}`;
          return (
            <g key={`${d.label}-${i}`}>
              <title>{tooltip}</title>
              {hasSecondary ? (
                <>
                  <rect
                    x={xCenter - bw - 1}
                    y={pad.top + plotH - h1}
                    width={bw}
                    height={h1}
                    rx={Math.min(4, bw / 2)}
                    fill={color}
                  />
                  <rect
                    x={xCenter + 1}
                    y={pad.top + plotH - h2}
                    width={bw}
                    height={h2}
                    rx={Math.min(4, bw / 2)}
                    fill={secondaryColor}
                    opacity={0.85}
                  />
                </>
              ) : (
                <rect
                  x={xCenter - bw / 2}
                  y={pad.top + plotH - h1}
                  width={bw}
                  height={h1}
                  rx={Math.min(4, bw / 2)}
                  fill={color}
                />
              )}
              {showLabel && (
                <text
                  x={xCenter}
                  y={H - 12}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#777780"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ChartLegend({
  items,
  className,
}: {
  items: Array<{ label: string; color: string }>;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#777780]", className)}>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function HorizontalBars({
  items,
  formatValue,
  color = "#101014",
  emptyLabel = "No data for this period.",
}: {
  items: Array<{ label: string; valueMinor: number; sublabel?: string }>;
  formatValue: (minor: number) => string;
  color?: string;
  emptyLabel?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.valueMinor));
  if (items.length === 0) {
    return <p className="rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-6 text-center text-xs text-[#777780]">{emptyLabel}</p>;
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.label}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate font-medium capitalize text-[#101014]" title={item.label}>
              {item.label}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-[#101014]">
              {formatValue(item.valueMinor)}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#F1F1EC]">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.max(2, Math.round((item.valueMinor / max) * 100))}%`, backgroundColor: color }}
            />
          </div>
          {item.sublabel && <p className="mt-1 text-[11px] text-[#777780]">{item.sublabel}</p>}
        </li>
      ))}
    </ul>
  );
}
