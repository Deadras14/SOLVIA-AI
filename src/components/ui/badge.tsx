import React from "react";
import { cn } from "@/lib/utilities/cn";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "navy" | "accent" | "info" | "success" | "warning" | "danger";
}

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  const variants: Record<NonNullable<BadgeProps["variant"]>, string> = {
    default: "bg-[#F1F1EC] text-[#101014] border-[#E8E8E3]",
    navy: "bg-[#101014] text-[#FAFAF7] border-[#101014]",
    accent: "bg-[#B6F184] text-[#101014] border-[#9edc69] font-semibold",
    info: "bg-[#101014]/5 text-[#101014] border-[#E8E8E3]",
    success: "bg-[#B6F184]/30 text-[#101014] border-[#B6F184]",
    warning: "bg-amber-50 text-amber-900 border-amber-200",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-medium",
        variants[variant],
        className
      )}
      {...props}
    />
  );
}
