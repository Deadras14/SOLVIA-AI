import React from "react";
import { Link } from "react-router-dom";
import { FlaskConical, Sparkles } from "lucide-react";

export function BrandLogo({
  compact = false,
  inverted = false,
}: {
  compact?: boolean;
  inverted?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5 font-semibold tracking-tight">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-xs ${
          inverted ? "bg-[#B6F184] text-[#101014]" : "bg-[#101014] text-[#B6F184]"
        }`}
      >
        <Sparkles className="h-4 w-4" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span
            className={`text-sm font-bold tracking-tight ${
              inverted ? "text-[#FAFAF7]" : "text-[#101014]"
            }`}
          >
            SOLVIA
          </span>
          <span
            className={`text-[10px] font-medium ${
              inverted ? "text-[#777780]" : "text-[#777780]"
            }`}
          >
            AI Workspace
          </span>
        </span>
      )}
    </span>
  );
}

export function DemoModeBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B1B22] bg-[#101014] px-4 py-2 text-xs text-[#FAFAF7]"
    >
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[#B6F184] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#101014]">
          <FlaskConical className="h-3 w-3" />
          Demo Mode
        </span>
        <span className="text-[#FAFAF7]/80">
          {compact
            ? "Local Cloudflare D1/R2 + Mock AI active — no paid API keys or live billing."
            : "Running on Cloudflare Workers, local D1/R2, and Mock AI. No paid API keys or live billing active."}
        </span>
      </div>
      <Link
        to="/app/settings/usage"
        className="font-medium text-[#B6F184] underline underline-offset-2 hover:text-white"
      >
        Cloudflare status
      </Link>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184] shadow-xs">
        {icon}
      </div>
      <h4 className="text-sm font-semibold text-[#101014]">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-[#777780]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
