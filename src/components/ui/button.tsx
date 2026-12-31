import React from "react";
import { cn } from "@/lib/utilities/cn";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "accent" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[#101014] text-[#FAFAF7] hover:bg-[#1B1B22] active:scale-[0.99] shadow-xs border border-transparent",
      accent:
        "bg-[#B6F184] text-[#101014] hover:bg-[#a5e66f] active:scale-[0.99] shadow-xs border border-transparent font-semibold",
      secondary:
        "bg-[#F1F1EC] text-[#101014] hover:bg-[#E8E8E3] active:scale-[0.99] border border-[#E8E8E3]",
      outline:
        "bg-white text-[#101014] hover:bg-[#FAFAF7] active:scale-[0.99] border border-[#E8E8E3] shadow-2xs",
      ghost: "bg-transparent text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]",
      danger:
        "bg-rose-600 text-white hover:bg-rose-700 active:scale-[0.99] border border-transparent",
    };

    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-9 px-3.5 text-xs font-medium rounded-full",
      md: "h-10 px-4.5 text-sm font-medium rounded-full",
      lg: "h-12 px-6 text-sm font-semibold rounded-full",
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center justify-center gap-2 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#101014] disabled:pointer-events-none disabled:opacity-50 cursor-pointer whitespace-nowrap",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
