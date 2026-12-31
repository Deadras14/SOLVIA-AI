import React from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  Bell,
  CalendarDays,
  CheckSquare,
  Globe,
  LayoutDashboard,
  Lock,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { getClientTimeZone } from "@/lib/personal/api";
import { UI_LANGUAGES, type UiLanguage } from "@/lib/personal/i18n";
import { cn } from "@/lib/utilities/cn";
import { usePersonalI18n } from "./context";

export type PersonalPageKey =
  | "overview"
  | "tasks"
  | "calendar"
  | "reminders"
  | "expenses"
  | "budget"
  | "insights";

export interface PersonalTab {
  key: PersonalPageKey;
  href: string;
  labelKey: string;
  icon: LucideIcon;
}

export const PERSONAL_TABS: PersonalTab[] = [
  { key: "overview", href: "/app/personal", labelKey: "nav.overview", icon: LayoutDashboard },
  { key: "tasks", href: "/app/personal/tasks", labelKey: "nav.tasks", icon: CheckSquare },
  { key: "calendar", href: "/app/personal/calendar", labelKey: "nav.calendar", icon: CalendarDays },
  { key: "reminders", href: "/app/personal/reminders", labelKey: "nav.reminders", icon: Bell },
  { key: "expenses", href: "/app/personal/expenses", labelKey: "nav.expenses", icon: Wallet },
  { key: "budget", href: "/app/personal/budget", labelKey: "nav.budget", icon: BarChart3 },
  { key: "insights", href: "/app/personal/insights", labelKey: "nav.insights", icon: Sparkles },
];

function isTabActive(active: PersonalPageKey, key: PersonalPageKey): boolean {
  if (active === key) return true;
  // Friendly compatibility: /app/personal/expenses highlights Expenses, etc.
  if (key === "overview" && active === "overview") return true;
  return false;
}

export function PersonalLayout({
  page,
  title,
  subtitle,
  actions,
  children,
}: {
  page: PersonalPageKey;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { language, setLanguage, t } = usePersonalI18n();
  const timezone = getClientTimeZone();

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3 py-1 text-[11px] font-semibold text-[#101014]">
                <Lock className="h-3 w-3" />
                {t("common.personalDesk")} · {t("common.isolated")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-white px-3 py-1 text-[11px] font-medium text-[#777780]">
                <Globe className="h-3 w-3" />
                {timezone}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#777780]">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="personal-ui-language">
              {t("common.language")}
            </label>
            <select
              id="personal-ui-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as UiLanguage)}
              className="h-10 cursor-pointer rounded-full border border-[#E8E8E3] bg-white px-4 text-xs font-semibold text-[#101014] focus:border-[#101014] focus:outline-none focus:ring-2 focus:ring-[#B6F184]/60"
              title={t("common.language")}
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

        <nav
          aria-label="Personal Desk sections"
          className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1"
        >
          {PERSONAL_TABS.map((tab) => {
            const active = isTabActive(page, tab.key);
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
                {t(tab.labelKey)}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mt-6 animate-fade-up space-y-6">{children}</main>
    </div>
  );
}
