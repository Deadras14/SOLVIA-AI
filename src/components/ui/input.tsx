import React from "react";
import { cn } from "@/lib/utilities/cn";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-10 w-full rounded-xl border border-[#E8E8E3] bg-white px-3.5 text-sm text-[#101014] placeholder:text-[#777780]/70 transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-10 w-full rounded-xl border border-[#E8E8E3] bg-white px-3 text-sm text-[#101014] transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Select.displayName = "Select";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-xl border border-[#E8E8E3] bg-white px-3.5 py-2.5 text-sm text-[#101014] placeholder:text-[#777780]/70 transition-colors focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60 disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";
