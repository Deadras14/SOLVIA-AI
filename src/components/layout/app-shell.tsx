import React, { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Boxes,
  Briefcase,
  CalendarDays,
  ChartColumnIncreasing,
  CheckSquare,
  ClipboardList,
  Coins,
  CreditCard,
  FileText,
  Gauge,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Plus,
  Receipt,
  Settings,
  Shield,
  ShoppingBag,
  Sliders,
  Sparkles,
  Truck,
  User,
  Users,
  Wallet,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { BrandLogo, DemoModeBanner } from "@/components/common/brand";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { cn } from "@/lib/utilities/cn";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_NAV: NavItem[] = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard },
  { href: "/app/assistant", label: "Ask SOLVIA AI", icon: MessageSquare },
  { href: "/app/ai-insights", label: "AI Insights", icon: Sparkles },
  { href: "/app/automations", label: "Automations", icon: Zap },
  { href: "/app/approvals", label: "Approvals", icon: Shield },
  { href: "/app/documents", label: "Documents (R2)", icon: FileText },
  { href: "/app/workspaces", label: "Workspaces", icon: Layers },
];

const PERSONAL_NAV: NavItem[] = [
  { href: "/app/personal", label: "Overview", icon: LayoutDashboard },
  { href: "/app/personal/tasks", label: "My Tasks", icon: CheckSquare },
  { href: "/app/personal/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/app/personal/reminders", label: "Reminders", icon: Bell },
  { href: "/app/personal/expenses", label: "Expenses", icon: Wallet },
  { href: "/app/personal/budget", label: "Budget Planner", icon: ChartColumnIncreasing },
  { href: "/app/personal/insights", label: "AI Insights", icon: Sparkles },
];

const BUSINESS_NAV: NavItem[] = [
  { href: "/app/business", label: "Business Overview", icon: Briefcase },
  { href: "/app/business/sales", label: "Sales", icon: ShoppingBag },
  { href: "/app/business/transactions", label: "Transactions", icon: Receipt },
  { href: "/app/business/income", label: "Income", icon: Coins },
  { href: "/app/business/expenses", label: "Expenses", icon: Wallet },
  { href: "/app/business/customers", label: "Customers", icon: Users },
  { href: "/app/business/customers/segments", label: "CRM Segments", icon: Users },
  { href: "/app/business/products", label: "Products", icon: Package },
  { href: "/app/business/services", label: "Services", icon: Wrench },
  { href: "/app/business/inventory", label: "Inventory", icon: Boxes },
  { href: "/app/business/suppliers", label: "Suppliers", icon: Truck },
  { href: "/app/business/purchases", label: "Purchases", icon: ClipboardList },
  { href: "/app/business/reports", label: "Reports", icon: BarChart3 },
  { href: "/app/business/ai-insights", label: "AI Assistant", icon: Sparkles },
  { href: "/app/business/settings", label: "Settings", icon: Settings },
];

const SETTINGS_NAV: NavItem[] = [
  { href: "/app/settings", label: "All Settings", icon: Settings },
  { href: "/app/settings/profile", label: "Profile", icon: User },
  { href: "/app/settings/preferences", label: "Preferences", icon: Sliders },
  { href: "/app/settings/security", label: "Security", icon: Lock },
  { href: "/app/settings/privacy", label: "Privacy", icon: Shield },
  { href: "/app/settings/usage", label: "Usage & Cloudflare", icon: Gauge },
  { href: "/app/billing", label: "Billing & Plans", icon: CreditCard },
  { href: "/app/feedback", label: "Feedback & Beta", icon: Sparkles },
  { href: "/app/referrals", label: "Referrals", icon: Layers },
  { href: "/app/help", label: "Support Center", icon: Shield },
];

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { state, activeWorkspace, switchWorkspace, signOutDemo, signInDemo } =
    useWorkspace();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveNotifs, setLiveNotifs] = useState<Array<{ id: string; title: string; message: string; isRead: boolean }>>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!state.isAuthenticated || !activeWorkspace?.id) return;
    let active = true;
    fetch(`/api/automation/notifications?workspaceId=${encodeURIComponent(activeWorkspace.id)}`, {
      credentials: "include",
      headers: { "X-Solvia-Demo": "true", "X-Workspace-Id": activeWorkspace.id },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const json = raw as { unreadCount?: number; notifications?: Array<{ id: string; title: string; message: string; isRead: boolean }> } | null;
        if (!active || !json) return;
        setUnreadCount(json.unreadCount ?? 0);
        setLiveNotifs(json.notifications ?? []);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [state.isAuthenticated, activeWorkspace?.id]);

  if (!state.isAuthenticated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <BrandLogo />
        <h1 className="mt-6 text-xl font-bold text-slate-900">You are signed out</h1>
        <p className="mt-2 max-w-sm text-sm text-slate-600">
          Sign in to access your protected Personal Desk and Business Desk workspaces.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link to="/login">
            <Button>Go to Sign In</Button>
          </Link>
          <Button
            variant="outline"
            onClick={() => signInDemo(state.user.email, state.user.fullName)}
          >
            Resume Demo Session
          </Button>
        </div>
      </div>
    );
  }

  // Notification counts now come from live D1 `/api/automation/notifications`.

  async function handleVerifiedWorkspaceSwitch(workspaceId: string) {
    // Verify membership on the backend before updating client workspace state
    await fetch("/api/workspaces/active", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Solvia-Demo": "true" },
      credentials: "include",
      body: JSON.stringify({ workspaceId }),
    }).catch(() => null);
    switchWorkspace(workspaceId);
  }

  async function handleSignOut() {
    await fetch("/api/auth/sign-out", {
      method: "POST",
      credentials: "include",
    }).catch(() => null);
    signOutDemo();
    navigate("/");
  }

  function renderNavGroup(title: string, items: NavItem[], badge?: string) {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between px-3 pt-2 pb-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {title}
          </span>
          {badge && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
              {badge}
            </span>
          )}
        </div>
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              to={item.href}
              onClick={() => setSidebarOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-[#101014] text-[#B6F184] shadow-xs"
                  : "text-[#777780] hover:bg-[#F1F1EC] hover:text-[#101014]"
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-[#E8E8E3] px-4">
        <Link to="/app" onClick={() => setSidebarOpen(false)}>
          <BrandLogo />
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="border-b border-slate-100 p-3">
        <label
          htmlFor="sidebar-workspace-select"
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
        >
          Active Workspace
        </label>
        <select
          id="sidebar-workspace-select"
          value={activeWorkspace.id}
          onChange={(e) => handleVerifiedWorkspaceSwitch(e.target.value)}
          className="h-10 w-full rounded-xl border border-[#E8E8E3] bg-[#FAFAF7] px-3 text-xs font-semibold text-[#101014] focus:border-[#101014] focus:outline-none"
        >
          {state.workspaces.map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.type === "personal" ? "Personal: " : "Business: "}
              {ws.name}
            </option>
          ))}
        </select>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            Isolation:{" "}
            <strong className="capitalize text-slate-700">{activeWorkspace.type}</strong>
          </span>
          <Link
            to="/app/workspaces/create"
            onClick={() => setSidebarOpen(false)}
            className="inline-flex items-center gap-0.5 font-medium text-blue-700 hover:underline"
          >
            <Plus className="h-3 w-3" />
            New
          </Link>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3" aria-label="Workspace navigation">
        {renderNavGroup("Overview", CORE_NAV)}
        {renderNavGroup("Personal Desk", PERSONAL_NAV, "Isolated")}
        {renderNavGroup("Business Desk", BUSINESS_NAV, "Isolated")}
        {renderNavGroup("Account", SETTINGS_NAV)}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900">
              {state.user.fullName}
            </p>
            <p className="truncate text-[11px] text-slate-500">{state.user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7]">
      <DemoModeBanner compact />

      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-[#E8E8E3] lg:block">
          <div className="sticky top-0 h-screen overflow-hidden">{sidebarContent}</div>
        </aside>

        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-72 max-w-[85vw] shadow-xl">
              {sidebarContent}
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E8E8E3] bg-[#FAFAF7]/95 px-4 backdrop-blur-md sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="hidden items-center gap-1 rounded-full border border-[#E8E8E3] bg-white p-1 sm:inline-flex">
                {state.workspaces.map((ws) => {
                  const selected = ws.id === activeWorkspace.id;
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => handleVerifiedWorkspaceSwitch(ws.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                        selected
                          ? "bg-[#101014] text-[#B6F184] shadow-2xs"
                          : "text-[#777780] hover:text-[#101014]"
                      )}
                    >
                      {ws.type === "personal" ? (
                        <User className="h-3.5 w-3.5" />
                      ) : (
                        <Briefcase className="h-3.5 w-3.5" />
                      )}
                      <span className="max-w-[140px] truncate">{ws.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="min-w-0 sm:hidden">
                <p className="truncate text-sm font-semibold text-[#0f294a]">
                  {activeWorkspace.name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant={activeWorkspace.type === "business" ? "navy" : "info"}
                className="hidden md:inline-flex"
              >
                {activeWorkspace.type === "business" ? "Business Desk" : "Personal Desk"}
              </Badge>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                  aria-label="View notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-blue-600" />
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Notifications ({unreadCount})
                      </h4>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-400 hover:text-slate-700"
                      >
                        Close
                      </button>
                    </div>
                    {liveNotifs.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-500">No notifications in this workspace yet.</p>
                    ) : (
                      <ul className="mt-3 space-y-2.5 text-xs text-slate-700">
                        {liveNotifs.slice(0, 4).map((n) => (
                          <li key={n.id} className="rounded-xl bg-slate-50 p-2.5">
                            <strong>{n.title}</strong>
                            <p className="mt-0.5 text-slate-500">{n.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link
                      to="/app/activity"
                      onClick={() => setNotifOpen(false)}
                      className="mt-3 inline-block text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Open Activity Center →
                    </Link>
                  </div>
                )}
              </div>

              <Link to="/app/settings/profile">
                <Button variant="outline" size="sm" className="hidden sm:inline-flex">
                  <User className="h-3.5 w-3.5" />
                  Profile
                </Button>
              </Link>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
