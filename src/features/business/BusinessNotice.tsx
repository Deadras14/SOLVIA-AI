import React from "react";
import { CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utilities/cn";

export type BusinessFlashTone = "success" | "info" | "warning" | "danger";

export interface BusinessFlash {
  tone: BusinessFlashTone;
  text: string;
}

/** Page-level status banner with a dismiss button. */
export function BusinessNotice({
  flash,
  onDismiss,
  className,
}: {
  flash: BusinessFlash | null;
  onDismiss: () => void;
  className?: string;
}) {
  if (!flash) return null;
  const tones: Record<BusinessFlashTone, string> = {
    success: "border-[#B6F184] bg-[#B6F184]/20 text-[#101014]",
    info: "border-[#E8E8E3] bg-[#F7F7F3] text-[#101014]",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    danger: "border-rose-200 bg-rose-50 text-rose-700",
  };
  const Icon = flash.tone === "success" ? CheckCircle2 : Info;
  return (
    <div
      role={flash.tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm leading-relaxed",
        tones[flash.tone],
        className
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">{flash.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-60 transition-opacity hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
