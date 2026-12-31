import React, { useEffect } from "react";
import { AlertCircle, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utilities/cn";
import { usePersonalI18n } from "./context";

export type NoticeTone = "info" | "success" | "warning" | "danger" | "dark";

const NOTICE_STYLES: Record<NoticeTone, string> = {
  info: "border-[#E8E8E3] bg-[#F7F7F3] text-[#101014]",
  success: "border-[#B6F184] bg-[#B6F184]/20 text-[#101014]",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
  dark: "border-[#101014] bg-[#101014] text-[#FAFAF7]",
};

export function InlineNotice({
  tone = "info",
  children,
  className,
  role,
}: {
  tone?: NoticeTone;
  children: React.ReactNode;
  className?: string;
  role?: "status" | "alert";
}) {
  return (
    <div
      role={role ?? (tone === "danger" ? "alert" : "status")}
      className={cn(
        "flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm leading-relaxed",
        NOTICE_STYLES[tone],
        className
      )}
    >
      {children}
    </div>
  );
}

export function LoadingBlock({ label }: { label?: string }) {
  const { t } = usePersonalI18n();
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-[#E8E8E3] bg-white px-6 py-16 text-sm text-[#777780]"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-5 w-5 animate-spin text-[#101014]" />
      <span>{label ?? t("common.loading")}</span>
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = usePersonalI18n();
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-3xl border border-rose-200 bg-rose-50 px-5 py-5 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">{t("common.loadingError")}</p>
          <p className="mt-0.5 text-rose-700">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="shrink-0">
          <RefreshCw className="h-3.5 w-3.5" />
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={htmlFor}
        className="block text-xs font-semibold tracking-wide text-[#4b4b55]"
      >
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs leading-relaxed text-[#777780]">{hint}</p>}
      {error && (
        <p className="text-xs font-medium text-rose-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg" | "xl";
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const widths = {
    md: "max-w-lg",
    lg: "max-w-2xl",
    xl: "max-w-3xl",
  };

  return (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#101014]/45 p-4 backdrop-blur-xs sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "mx-auto my-4 w-full overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white shadow-2xl sm:my-10",
          widths[size]
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E8E8E3] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-[#101014]">{title}</h2>
            {description && (
              <p className="mt-1 text-sm leading-relaxed text-[#777780]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E8E8E3] bg-[#FAFAF7] px-5 py-4 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  confirmVariant = "danger",
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "accent" | "secondary" | "outline" | "ghost" | "danger";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = usePersonalI18n();
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            {cancelLabel ?? t("common.cancel")}
          </Button>
          <Button variant={confirmVariant} size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? t("common.saving") : confirmLabel ?? t("common.delete")}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-[#4b4b55]">{body}</p>
    </Modal>
  );
}

export function ProgressBar({
  percent,
  tone = "normal",
  className,
}: {
  percent: number | null | undefined;
  tone?: "normal" | "success" | "warning" | "danger";
  className?: string;
}) {
  const raw = typeof percent === "number" && Number.isFinite(percent) ? percent : 0;
  const width = Math.max(0, Math.min(100, raw));
  const tones: Record<string, string> = {
    normal: "bg-[#101014]",
    success: "bg-[#101014]",
    warning: "bg-amber-500",
    danger: "bg-rose-500",
  };
  return (
    <div
      className={cn("h-2 w-full overflow-hidden rounded-full bg-[#EFEFEA]", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-300", tones[tone])}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: Array<{ value: T; label: React.ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl border border-[#E8E8E3] bg-white p-1",
        className
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors",
              active
                ? "bg-[#101014] text-[#B6F184] shadow-2xs"
                : "text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "default" | "accent" | "warning" | "danger";
}) {
  const iconTones: Record<string, string> = {
    default: "bg-[#F1F1EC] text-[#101014]",
    accent: "bg-[#B6F184] text-[#101014]",
    warning: "bg-amber-100 text-amber-800",
    danger: "bg-rose-100 text-rose-700",
  };
  return (
    <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5 shadow-[0_1px_2px_rgba(16,16,20,0.03)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-[#777780]">{label}</p>
        {icon && (
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl",
              iconTones[tone]
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-[#101014]">{value}</div>
      {hint && <div className="mt-1 text-xs leading-relaxed text-[#777780]">{hint}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className,
  contentClassName,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-3xl border border-[#E8E8E3] bg-white shadow-[0_1px_2px_rgba(16,16,20,0.03)]",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E3]/80 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-[#101014]">{title}</h2>
          {description && (
            <p className="mt-1 text-sm leading-relaxed text-[#777780]">{description}</p>
          )}
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      <div className={cn("p-5 sm:p-6", contentClassName)}>{children}</div>
    </section>
  );
}

export function MiniEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-8 text-center">
      {icon && (
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184]">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-[#101014]">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#777780]">{description}</p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Badge helpers
// ---------------------------------------------------------------------------

export function PriorityBadge({ priority }: { priority: string }) {
  const variant: BadgeProps["variant"] =
    priority === "urgent"
      ? "danger"
      : priority === "high"
      ? "warning"
      : priority === "medium"
      ? "info"
      : "default";
  const label = priority.charAt(0).toUpperCase() + priority.slice(1);
  return <Badge variant={variant}>{label}</Badge>;
}

export function TaskStatusBadge({ status }: { status: string }) {
  const variant: BadgeProps["variant"] =
    status === "completed"
      ? "success"
      : status === "in_progress"
      ? "accent"
      : status === "archived"
      ? "default"
      : "info";
  const label = status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return <Badge variant={variant}>{label}</Badge>;
}

export function DeliveryStatusBadge({ status }: { status: string }) {
  const variant: BadgeProps["variant"] =
    status === "sent"
      ? "success"
      : status === "failed"
      ? "danger"
      : status === "queued"
      ? "info"
      : "warning";
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return <Badge variant={variant}>{label}</Badge>;
}

export function SourceBadge({ source }: { source: string }) {
  const { t } = usePersonalI18n();
  const key =
    source === "document"
      ? "ai.source.document"
      : source === "assistant"
      ? "ai.source.assistant"
      : "ai.source.natural_language";
  return <Badge variant="default">{t(key)}</Badge>;
}
