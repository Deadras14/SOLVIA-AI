import React, { useCallback, useEffect, useState } from "react";
import { Gift, Globe, LifeBuoy, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utilities/cn";

type GrowthTab = "referrals" | "support" | "global";

interface ReferralResp {
  code: { referralCode: string; status: string };
  referrals: Array<{ id: string; status: string; attributedAt: string }>;
}

interface TicketRow {
  id: string;
  subject: string;
  description: string;
  priority: string;
  status: string;
  createdAt: string;
}

interface GlobalAdminResp {
  metrics: {
    totalAccounts: number;
    activeMarkets: number;
    configuredMarkets: number;
    totalSubscriptions: number;
    totalReferrals: number;
    openSupportTickets: number;
  };
  accountsByCountry: Record<string, number>;
}

const HEADERS = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

export default function GlobalGrowthPage({ initialTab = "referrals" }: { initialTab?: GrowthTab }) {
  const [tab, setTab] = useState<GrowthTab>(initialTab);
  const [refData, setRefData] = useState<ReferralResp | null>(null);
  const [redeemCode, setRedeemCode] = useState("");
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [subject, setSubject] = useState("");
  const [desc, setDesc] = useState("");
  const [admin, setAdmin] = useState<GlobalAdminResp | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [rRes, tRes] = await Promise.all([
      fetch("/api/global/referrals", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<ReferralResp> : null)),
      fetch("/api/global/support/tickets", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<{ tickets: TicketRow[] }> : null)),
    ]);
    setRefData(rRes);
    setTickets(tRes?.tickets ?? []);
    if (tab === "global") {
      const gRes = await fetch("/api/global/admin/global", { credentials: "include", headers: HEADERS });
      if (gRes.ok) setAdmin((await gRes.json()) as GlobalAdminResp);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitRedeem(e: React.FormEvent) {
    e.preventDefault();
    if (!redeemCode.trim()) return;
    const res = await fetch("/api/global/referrals/redeem", {
      method: "POST",
      credentials: "include",
      headers: HEADERS,
      body: JSON.stringify({ code: redeemCode.trim() }),
    });
    const json = (await res.json()) as { error?: string; ok?: boolean };
    setMsg(json.ok ? "Referral code attributed. Rewards require admin approval." : json.error || "Could not redeem code.");
    setRedeemCode("");
    await load();
  }

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !desc.trim()) return;
    const res = await fetch("/api/global/support/tickets", {
      method: "POST",
      credentials: "include",
      headers: HEADERS,
      body: JSON.stringify({ subject, description: desc, priority: "medium" }),
    });
    if (res.ok) {
      setSubject("");
      setDesc("");
      setMsg("Support ticket created.");
      await load();
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
          <Globe className="h-3 w-3" /> Phase 11 · Growth & Global Operations
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
          Referrals, Support &amp; Global Markets
        </h1>
        <p className="mt-1 text-sm text-[#777780]">
          Philippines is the active initial market; international markets are pre-configured pending legal and payment verification.
        </p>
      </header>

      {msg && (
        <div className="rounded-2xl border border-[#B6F184] bg-[#B6F184]/20 px-4 py-3 text-xs font-medium text-[#101014]">
          {msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["referrals", "Referral Program"],
            ["support", "Support Tickets"],
            ["global", "Global Admin"],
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

      {tab === "referrals" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-[#101014] bg-[#101014] p-6 text-white">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#B6F184]">
              <Gift className="h-4 w-4" /> Your Referral Code
            </p>
            <p className="mt-3 font-mono text-2xl font-bold tracking-wider">
              {refData?.code.referralCode ?? "Loading…"}
            </p>
            <p className="mt-2 text-xs text-white/70">
              Self-referrals and duplicate redemptions are blocked. Rewards require admin approval.
            </p>
          </div>
          <form onSubmit={submitRedeem} className="space-y-3 rounded-3xl border border-[#E8E8E3] bg-white p-6">
            <h2 className="text-sm font-semibold text-[#101014]">Redeem a Referral Code</h2>
            <input value={redeemCode} onChange={(e) => setRedeemCode(e.target.value)} placeholder="SOLVIA-XXXXXX" className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm uppercase" />
            <Button type="submit" variant="accent">Apply Code</Button>
          </form>
        </div>
      )}

      {tab === "support" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={submitTicket} className="space-y-3 rounded-3xl border border-[#E8E8E3] bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
              <LifeBuoy className="h-4 w-4" /> Open Support Ticket
            </h2>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm" required />
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="How can we help?" className="w-full rounded-xl border border-[#E8E8E3] p-3 text-sm" rows={3} required />
            <Button type="submit"><Plus className="h-4 w-4" /> Submit Ticket</Button>
          </form>
          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
            <h2 className="text-sm font-semibold text-[#101014]">Your Tickets ({tickets.length})</h2>
            {tickets.length === 0 ? (
              <p className="mt-3 text-xs text-[#777780]">No support tickets yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#E8E8E3] text-xs">
                {tickets.map((t) => (
                  <div key={t.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#101014]">{t.subject}</span>
                      <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-semibold uppercase">{t.status}</span>
                    </div>
                    <p className="mt-1 text-[#777780]">{t.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "global" && (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
          <h2 className="text-sm font-semibold text-[#101014]">Global Operations Metrics (Real D1)</h2>
          {!admin ? (
            <p className="mt-3 text-xs text-[#777780]">Admin authorization required.</p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-2xl bg-[#FAFAF7] p-4">
                <p className="text-xs text-[#777780]">Active / Configured Markets</p>
                <p className="mt-1 text-xl font-bold text-[#101014]">{admin.metrics.activeMarkets} / {admin.metrics.configuredMarkets}</p>
              </div>
              <div className="rounded-2xl bg-[#FAFAF7] p-4">
                <p className="text-xs text-[#777780]">Total Accounts</p>
                <p className="mt-1 text-xl font-bold text-[#101014]">{admin.metrics.totalAccounts}</p>
              </div>
              <div className="rounded-2xl bg-[#FAFAF7] p-4">
                <p className="text-xs text-[#777780]">Referrals / Open Tickets</p>
                <p className="mt-1 text-xl font-bold text-[#101014]">{admin.metrics.totalReferrals} / {admin.metrics.openSupportTickets}</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
