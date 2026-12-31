import React, { useCallback, useEffect, useState } from "react";
import { Check, CreditCard, FileText, Gauge, Receipt, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMinor } from "@/lib/personal/money";
import { cn } from "@/lib/utilities/cn";

type BillingTab = "plans" | "subscription" | "usage" | "invoices" | "history" | "admin";

interface PlanRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  priceMinor: number;
  currency: string;
  billingInterval: string;
  features: string[];
  entitlements: Record<string, number | boolean>;
}

interface UsageBucket {
  used: number;
  limit: number;
  remaining: number;
}

interface SubResponse {
  effectiveStatus: string;
  plan: PlanRow | null;
  subscription: { id: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  usage: Record<string, UsageBucket>;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  amountMinor: number;
  currency: string;
  status: string;
  issuedAt: string;
}

interface TxRow {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  provider: string;
  paymentMethod: string | null;
  createdAt: string;
}

interface AdminOverview {
  metrics: {
    totalSubscriptions: number;
    activePaidSubscriptions: number;
    freeAccounts: number;
    mrrMinor: number;
    arrEstimateMinor: number;
    failedPayments: number;
    confirmedPaidTransactions: number;
  };
}

const HEADERS = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

export default function BillingPage({ initialTab = "plans" }: { initialTab?: BillingTab }) {
  const [tab, setTab] = useState<BillingTab>(initialTab);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [providerConfigured, setProviderConfigured] = useState(false);
  const [sub, setSub] = useState<SubResponse | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [txs, setTxs] = useState<TxRow[]>([]);
  const [admin, setAdmin] = useState<AdminOverview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [pRes, sRes, iRes, hRes] = await Promise.all([
      fetch("/api/billing/plans", { credentials: "include", headers: HEADERS }).then((r) => r.json() as Promise<{ plans: PlanRow[]; providerConfigured: boolean }>),
      fetch("/api/billing/subscription", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<SubResponse> : null)),
      fetch("/api/billing/invoices", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<{ invoices: InvoiceRow[] }> : null)),
      fetch("/api/billing/history", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<{ transactions: TxRow[] }> : null)),
    ]);
    setPlans(pRes.plans ?? []);
    setProviderConfigured(Boolean(pRes.providerConfigured));
    setSub(sRes);
    setInvoices(iRes?.invoices ?? []);
    setTxs(hRes?.transactions ?? []);

    if (tab === "admin") {
      const aRes = await fetch("/api/billing/admin/overview", { credentials: "include", headers: HEADERS });
      if (aRes.ok) setAdmin((await aRes.json()) as AdminOverview);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function selectPlan(planId: string) {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        credentials: "include",
        headers: HEADERS,
        body: JSON.stringify({ planId }),
      });
      const json = (await res.json()) as { checkoutUrl?: string; message?: string; activated?: boolean; error?: string };
      if (json.checkoutUrl) {
        window.location.href = json.checkoutUrl;
        return;
      }
      setMsg(json.message || json.error || (json.activated ? "Plan activated." : "Checkout intent recorded."));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function cancelSub() {
    await fetch("/api/billing/subscription/cancel", { method: "POST", credentials: "include", headers: HEADERS });
    setMsg("Subscription marked cancelled.");
    await load();
  }

  async function reactivateSub() {
    await fetch("/api/billing/subscription/reactivate", { method: "POST", credentials: "include", headers: HEADERS });
    setMsg("Subscription reactivated.");
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
            <CreditCard className="h-3 w-3" /> Phase 8 · Subscriptions & Billing
          </span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">Billing & Plans</h1>
          <p className="mt-1 text-sm text-[#777780]">
            Database-driven SaaS plans, backend-enforced entitlements, PayMongo checkout adapter (GCash, Maya, Cards), and real usage metering.
          </p>
        </div>
        <div className="rounded-full border border-[#E8E8E3] bg-white px-4 py-2 text-xs font-semibold text-[#101014]">
          Provider: PayMongo ({providerConfigured ? "Configured" : "Awaiting Credentials"})
        </div>
      </header>

      {msg && (
        <div className="rounded-2xl border border-[#B6F184] bg-[#B6F184]/20 px-4 py-3 text-xs font-medium text-[#101014]">
          {msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["plans", "Plans"],
            ["subscription", "Current Subscription"],
            ["usage", "Usage"],
            ["invoices", "Invoices"],
            ["history", "Payment History"],
            ["admin", "Admin Overview"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              "cursor-pointer rounded-full px-4 py-2 text-xs font-semibold",
              tab === k ? "bg-[#101014] text-[#B6F184]" : "border border-[#E8E8E3] bg-white text-[#4b4b55]"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "plans" && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {plans.map((p) => {
            const isCurrent = sub?.plan?.id === p.id;
            const highlight = p.slug === "business-pro";
            return (
              <div
                key={p.id}
                className={cn(
                  "flex flex-col justify-between rounded-3xl border p-5",
                  highlight ? "border-[#101014] bg-[#101014] text-[#FAFAF7]" : "border-[#E8E8E3] bg-white text-[#101014]"
                )}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">{p.name}</h2>
                    {isCurrent && (
                      <span className="rounded-full bg-[#B6F184] px-2 py-0.5 text-[10px] font-semibold text-[#101014]">
                        Current
                      </span>
                    )}
                  </div>
                  <p className={cn("mt-2 text-2xl font-bold", highlight ? "text-[#B6F184]" : "text-[#101014]")}>
                    {formatMinor(p.priceMinor, p.currency)}
                    <span className="text-xs font-normal opacity-70">
                      {p.priceMinor === 0 ? " / forever" : ` / ${p.billingInterval}`}
                    </span>
                  </p>
                  <p className={cn("mt-2 text-xs", highlight ? "text-white/70" : "text-[#777780]")}>{p.description}</p>
                  <ul className="mt-4 space-y-2 text-xs">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", highlight ? "text-[#B6F184]" : "text-[#101014]")} />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Button
                  className="mt-6 w-full"
                  variant={highlight ? "accent" : isCurrent ? "outline" : "primary"}
                  disabled={busy || isCurrent}
                  onClick={() => selectPlan(p.id)}
                >
                  {isCurrent ? "Active Plan" : p.priceMinor === 0 ? "Switch to Free" : "Choose Plan"}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {tab === "subscription" && (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#777780]">Current Plan</p>
              <h2 className="mt-1 text-xl font-semibold text-[#101014]">{sub?.plan?.name ?? "Free"}</h2>
              <p className="text-xs text-[#777780]">Status: <strong className="capitalize text-[#101014]">{sub?.effectiveStatus ?? "free"}</strong></p>
            </div>
            <div className="flex gap-2">
              {sub?.subscription && sub.effectiveStatus !== "cancelled" && (
                <Button variant="outline" size="sm" onClick={cancelSub}>Cancel Subscription</Button>
              )}
              {sub?.effectiveStatus === "cancelled" && (
                <Button variant="accent" size="sm" onClick={reactivateSub}>Reactivate</Button>
              )}
            </div>
          </div>
          <p className="rounded-2xl bg-[#FAFAF7] p-3 text-xs text-[#4b4b55]">
            Paid subscriptions are activated strictly after server-side PayMongo webhook signature verification — never from browser redirects.
          </p>
        </div>
      )}

      {tab === "usage" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(sub?.usage ?? {}).map(([key, bucket]) => {
            const pct = bucket.limit > 0 ? Math.min(100, Math.round((bucket.used / bucket.limit) * 100)) : 0;
            return (
              <div key={key} className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                <div className="flex items-center justify-between text-xs text-[#777780]">
                  <span className="capitalize">{key.replace("_", " ")}</span>
                  <Gauge className="h-4 w-4 text-[#101014]" />
                </div>
                <p className="mt-2 text-lg font-bold text-[#101014]">
                  {bucket.used} / {bucket.limit}
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F1F1EC]">
                  <div className="h-full rounded-full bg-[#101014]" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-[11px] text-[#777780]">{bucket.remaining} remaining this period</p>
              </div>
            );
          })}
        </div>
      )}

      {tab === "invoices" && (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]"><FileText className="h-4 w-4" /> Billing Invoices</h2>
          {invoices.length === 0 ? (
            <p className="mt-3 text-xs text-[#777780]">No invoices issued yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-[#E8E8E3] text-xs">
              {invoices.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="font-mono font-semibold text-[#101014]">{inv.invoiceNumber}</p>
                    <p className="text-[#777780]">{inv.issuedAt.slice(0, 10)} · {inv.status}</p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatMinor(inv.amountMinor, inv.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "history" && (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]"><Receipt className="h-4 w-4" /> Payment History</h2>
          {txs.length === 0 ? (
            <p className="mt-3 text-xs text-[#777780]">No payment transactions yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-[#E8E8E3] text-xs">
              {txs.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="font-semibold capitalize text-[#101014]">{t.provider} · {t.status}</p>
                    <p className="text-[#777780]">{t.createdAt.slice(0, 10)} {t.paymentMethod ? `· ${t.paymentMethod}` : ""}</p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatMinor(t.amountMinor, t.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "admin" && (
        <div className="space-y-4">
          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]"><ShieldCheck className="h-4 w-4" /> Admin Billing Metrics (Real D1 Records)</h2>
            {!admin ? (
              <p className="mt-3 text-xs text-[#777780]">Admin access required or loading metrics…</p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl bg-[#FAFAF7] p-4">
                  <p className="text-xs text-[#777780]">Total Subscriptions</p>
                  <p className="mt-1 text-xl font-bold text-[#101014]">{admin.metrics.totalSubscriptions}</p>
                </div>
                <div className="rounded-2xl bg-[#FAFAF7] p-4">
                  <p className="text-xs text-[#777780]">Active Paid</p>
                  <p className="mt-1 text-xl font-bold text-[#101014]">{admin.metrics.activePaidSubscriptions}</p>
                </div>
                <div className="rounded-2xl bg-[#101014] p-4 text-white">
                  <p className="text-xs text-white/70">Confirmed MRR</p>
                  <p className="mt-1 text-xl font-bold text-[#B6F184]">{formatMinor(admin.metrics.mrrMinor, "PHP")}</p>
                </div>
                <div className="rounded-2xl bg-[#FAFAF7] p-4">
                  <p className="text-xs text-[#777780]">ARR Estimate</p>
                  <p className="mt-1 text-xl font-bold text-[#101014]">{formatMinor(admin.metrics.arrEstimateMinor, "PHP")}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
