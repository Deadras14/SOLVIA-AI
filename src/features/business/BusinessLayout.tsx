import React from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  Boxes,
  Briefcase,
  ClipboardList,
  Coins,
  Globe,
  Layers,
  Lock,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { getClientTimeZone } from "@/lib/personal/api";
import { UI_LANGUAGES, type UiLanguage } from "@/lib/personal/i18n";
import { cn } from "@/lib/utilities/cn";
import { usePersonalI18n } from "@/features/personal/context";
import { ErrorBlock, LoadingBlock } from "@/features/personal/ui";
import { translateBiz } from "@/lib/business/i18n";
import { useBusiness } from "./context";

export type BusinessPageKey =
  | "overview"
  | "sales"
  | "transactions"
  | "income"
  | "expenses"
  | "inventory"
  | "suppliers"
  | "purchases"
  | "customers"
  | "products"
  | "services"
  | "reports"
  | "ai"
  | "settings";

export interface BusinessTab {
  key: BusinessPageKey;
  href: string;
  label: string;
  icon: LucideIcon;
}

export const BUSINESS_TABS: BusinessTab[] = [
  { key: "overview", href: "/app/business", label: "Business Overview", icon: Briefcase },
  { key: "sales", href: "/app/business/sales", label: "Sales", icon: ShoppingBag },
  { key: "transactions", href: "/app/business/transactions", label: "Transactions", icon: Receipt },
  { key: "income", href: "/app/business/income", label: "Income", icon: Coins },
  { key: "expenses", href: "/app/business/expenses", label: "Expenses", icon: Wallet },
  { key: "customers", href: "/app/business/customers", label: "Customers", icon: Users },
  { key: "products", href: "/app/business/products", label: "Products", icon: Package },
  { key: "services", href: "/app/business/services", label: "Services", icon: Wrench },
  { key: "inventory", href: "/app/business/inventory", label: "Inventory", icon: Boxes },
  { key: "suppliers", href: "/app/business/suppliers", label: "Suppliers", icon: Truck },
  { key: "purchases", href: "/app/business/purchases", label: "Purchases", icon: ClipboardList },
  { key: "reports", href: "/app/business/reports", label: "Reports", icon: BarChart3 },
  { key: "ai", href: "/app/business/ai-insights", label: "AI Assistant", icon: Sparkles },
  { key: "settings", href: "/app/business/settings", label: "Settings", icon: Settings },
];

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

export function BusinessLayout({
  page,
  title,
  subtitle,
  actions,
  children,
}: {
  page: BusinessPageKey;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { language, setLanguage } = usePersonalI18n();
  const { workspaces, activeWorkspace, activeWorkspaceId, setActiveWorkspaceId, loading, error, reload } =
    useBusiness();
  const timezone = getClientTimeZone();
  const bt = (text: string) => translateBiz(language, text);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex animate-fade-up flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3 py-1 text-[11px] font-semibold text-[#101014]">
                <Lock className="h-3 w-3" />
                {bt("Business Desk")} · {bt("Isolated")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3 py-1 text-[11px] font-medium text-[#777780]">
                <Globe className="h-3 w-3" />
                {timezone}
              </span>
              {activeWorkspace && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
                  {activeWorkspace.name}
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80">
                    {ROLE_LABEL[activeWorkspace.role] ?? activeWorkspace.role}
                  </span>
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#777780]">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {workspaces.length > 1 && (
              <>
                <label className="sr-only" htmlFor="business-workspace-select">
                  {bt("Switch business workspace")}
                </label>
                <select
                  id="business-workspace-select"
                  value={activeWorkspaceId ?? ""}
                  onChange={(e) => setActiveWorkspaceId(e.target.value)}
                  className="h-10 max-w-[220px] cursor-pointer rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60"
                  title={bt("Switch business workspace")}
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label className="sr-only" htmlFor="business-ui-language">
              {bt("Language")}
            </label>
            <select
              id="business-ui-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as UiLanguage)}
              className="h-10 cursor-pointer rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60"
              title={bt("Language")}
            >
              {UI_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
            {actions}
          </div>
        </div>

        <nav aria-label="Business Desk sections" className="flex flex-wrap gap-1.5">
          {BUSINESS_TABS.map((tab) => {
            const active = page === tab.key;
            const Icon = tab.icon;
            return (
              <Link
                key={tab.key}
                to={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors",
                  active
                    ? "bg-[#101014] text-[#B6F184] shadow-xs"
                    : "border border-[#E8E8E3] bg-white text-[#777780] hover:border-[#101014]/20 hover:text-[#101014]"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {bt(tab.label)}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mt-6 space-y-6">
        {loading && workspaces.length === 0 ? (
          <LoadingBlock label={bt("Loading business workspace…")} />
        ) : error && workspaces.length === 0 ? (
          <ErrorBlock message={error} onRetry={reload} />
        ) : !activeWorkspace ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-[#E8E8E3] bg-white px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184]">
              <Briefcase className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-[#101014]">{bt("No business workspace yet")}</h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#777780]">
              {bt("Create a business workspace from Workspaces to start recording sales, expenses, and customers.")}
            </p>
            <Link
              to="/app/workspaces"
              className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#101014] px-5 text-xs font-semibold text-[#B6F184] hover:bg-[#1B1B22]"
            >
              <Layers className="h-3.5 w-3.5" />
              {bt("Go to Workspaces")}
            </Link>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
