import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Megaphone, MessageSquarePlus, Sparkles, ThumbsUp, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utilities/cn";

type BetaTab = "feedback" | "requests" | "releases" | "admin";

interface FeedbackRow {
  id: string;
  category: string;
  title: string;
  description: string;
  status: string;
  createdAt: string;
}

interface FeatureReqRow {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  voteCount: number;
  hasVoted: boolean;
}

interface ReleaseRow {
  id: string;
  version: string;
  title: string;
  releaseNotes: string;
  publishedAt: string;
}

interface AdminBetaOverview {
  metrics: {
    totalRegisteredAccounts: number;
    activeBetaParticipants: number;
    pendingInvitations: number;
    feedbackCount: number;
    bugReportCount: number;
    analyticsEventCount: number;
  };
  invitations: Array<{ id: string; email: string; status: string; expiresAt: string }>;
  featureAdoption: Record<string, number>;
}

const HEADERS = { "X-Solvia-Demo": "true", "Content-Type": "application/json" };

export default function BetaFeedbackPage({ initialTab = "feedback" }: { initialTab?: BetaTab }) {
  const [tab, setTab] = useState<BetaTab>(initialTab);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [requests, setRequests] = useState<FeatureReqRow[]>([]);
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [admin, setAdmin] = useState<AdminBetaOverview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Feedback form
  const [category, setCategory] = useState("bug");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reproSteps, setReproSteps] = useState("");

  // Feature request form
  const [frTitle, setFrTitle] = useState("");
  const [frDesc, setFrDesc] = useState("");

  // Beta invite form (admin)
  const [inviteEmail, setInviteEmail] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [fRes, frRes, relRes] = await Promise.all([
      fetch("/api/beta/feedback", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<{ feedback: FeedbackRow[] }> : null)),
      fetch("/api/beta/feature-requests", { credentials: "include", headers: HEADERS }).then((r) => (r.ok ? r.json() as Promise<{ requests: FeatureReqRow[] }> : null)),
      fetch("/api/beta/releases").then((r) => r.json() as Promise<{ releases: ReleaseRow[] }>),
    ]);
    setFeedback(fRes?.feedback ?? []);
    setRequests(frRes?.requests ?? []);
    setReleases(relRes.releases ?? []);
    if (tab === "admin") {
      const aRes = await fetch("/api/beta/admin/overview", { credentials: "include", headers: HEADERS });
      if (aRes.ok) setAdmin((await aRes.json()) as AdminBetaOverview);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    const res = await fetch("/api/beta/feedback", {
      method: "POST",
      credentials: "include",
      headers: HEADERS,
      body: JSON.stringify({ category, title, description, reproSteps: reproSteps || undefined }),
    });
    if (res.ok) {
      setTitle("");
      setDescription("");
      setReproSteps("");
      setMsg("Thank you! Your feedback has been saved privately.");
      await load();
    } else {
      setMsg("Could not submit feedback. Please check all required fields.");
    }
  }

  async function submitFeatureReq(e: React.FormEvent) {
    e.preventDefault();
    if (!frTitle.trim() || !frDesc.trim()) return;
    const res = await fetch("/api/beta/feature-requests", {
      method: "POST",
      credentials: "include",
      headers: HEADERS,
      body: JSON.stringify({ title: frTitle, description: frDesc }),
    });
    if (res.ok) {
      setFrTitle("");
      setFrDesc("");
      setMsg("Feature request published for beta voting.");
      await load();
    }
  }

  async function toggleVote(req: FeatureReqRow) {
    const method = req.hasVoted ? "DELETE" : "POST";
    await fetch(`/api/beta/feature-requests/${req.id}/vote`, { method, credentials: "include", headers: HEADERS });
    await load();
  }

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    const res = await fetch("/api/beta/admin/invitations", {
      method: "POST",
      credentials: "include",
      headers: HEADERS,
      body: JSON.stringify({ email: inviteEmail.trim(), expiresInDays: 14 }),
    });
    const json = (await res.json()) as { oneTimeToken?: string; error?: string };
    if (res.ok && json.oneTimeToken) {
      setCreatedToken(json.oneTimeToken);
      setInviteEmail("");
      setMsg("Invitation created. Only the SHA-256 hash is stored in D1.");
      await load();
    } else {
      setMsg(json.error || "Could not create invitation.");
    }
  }

  async function revokeInvite(id: string) {
    await fetch(`/api/beta/admin/invitations/${id}/revoke`, { method: "POST", credentials: "include", headers: HEADERS });
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
          <Sparkles className="h-3 w-3" /> Phase 10 · Pilot Beta Program
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#101014] sm:text-3xl">
          Feedback, Feature Voting &amp; Beta Center
        </h1>
        <p className="mt-1 text-sm text-[#777780]">
          Report bugs, vote on roadmap features, view release notes, and manage private beta invitations.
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
            ["feedback", "Feedback & Bugs"],
            ["requests", "Feature Requests"],
            ["releases", "What's New"],
            ["admin", "Beta Admin"],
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

      {tab === "feedback" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={submitFeedback} className="space-y-3 rounded-3xl border border-[#E8E8E3] bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#101014]">
              <MessageSquarePlus className="h-4 w-4" /> Submit Feedback or Bug Report
            </h2>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm">
              <option value="bug">Bug report</option>
              <option value="general">General feedback</option>
              <option value="usability">Usability issue</option>
              <option value="performance">Performance issue</option>
              <option value="feature_request">Feature request</option>
            </select>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short title" className="h-10 w-full rounded-xl border border-[#E8E8E3] px-3 text-sm" required />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe what happened or what you'd like improved…" className="w-full rounded-xl border border-[#E8E8E3] p-3 text-sm" rows={3} required />
            {category === "bug" && (
              <textarea value={reproSteps} onChange={(e) => setReproSteps(e.target.value)} placeholder="Optional steps to reproduce" className="w-full rounded-xl border border-[#E8E8E3] p-3 text-xs" rows={2} />
            )}
            <Button type="submit" variant="accent">Submit privately</Button>
          </form>

          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
            <h2 className="text-sm font-semibold text-[#101014]">Your Submissions ({feedback.length})</h2>
            {feedback.length === 0 ? (
              <p className="mt-3 text-xs text-[#777780]">No feedback submitted yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#E8E8E3] text-xs">
                {feedback.map((f) => (
                  <div key={f.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#101014]">{f.title}</span>
                      <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[10px] font-semibold uppercase">{f.status}</span>
                    </div>
                    <p className="mt-1 text-[#777780]">{f.category} · {f.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "requests" && (
        <div className="space-y-4">
          <form onSubmit={submitFeatureReq} className="grid gap-2 rounded-3xl border border-[#E8E8E3] bg-white p-5 sm:grid-cols-3">
            <input value={frTitle} onChange={(e) => setFrTitle(e.target.value)} placeholder="Feature idea title" className="h-10 rounded-xl border border-[#E8E8E3] px-3 text-sm" required />
            <input value={frDesc} onChange={(e) => setFrDesc(e.target.value)} placeholder="Why would this help?" className="h-10 rounded-xl border border-[#E8E8E3] px-3 text-sm" required />
            <Button type="submit">Post Request</Button>
          </form>
          <div className="space-y-3">
            {requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-4 rounded-3xl border border-[#E8E8E3] bg-white p-5">
                <div>
                  <p className="text-sm font-semibold text-[#101014]">{r.title}</p>
                  <p className="mt-0.5 text-xs text-[#777780]">{r.description}</p>
                </div>
                <Button variant={r.hasVoted ? "accent" : "outline"} size="sm" onClick={() => toggleVote(r)}>
                  <ThumbsUp className="h-3.5 w-3.5" /> {r.voteCount}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "releases" && (
        <div className="space-y-4">
          {releases.map((rel) => (
            <article key={rel.id} className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-[#101014]" />
                <span className="rounded-full bg-[#101014] px-2.5 py-0.5 text-[10px] font-semibold text-[#B6F184]">{rel.version}</span>
                <span className="text-xs text-[#777780]">{rel.publishedAt.slice(0, 10)}</span>
              </div>
              <h2 className="mt-2 text-base font-semibold text-[#101014]">{rel.title}</h2>
              <p className="mt-1 text-sm text-[#4b4b55]">{rel.releaseNotes}</p>
            </article>
          ))}
        </div>
      )}

      {tab === "admin" && (
        <div className="space-y-4">
          {!admin ? (
            <div className="rounded-3xl border border-[#E8E8E3] bg-white p-6 text-xs text-[#777780]">
              Platform administrator access required to manage beta invitations and view aggregate analytics.
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                  <p className="flex items-center gap-1.5 text-xs text-[#777780]"><Users className="h-3.5 w-3.5" /> Registered Accounts</p>
                  <p className="mt-1 text-2xl font-bold text-[#101014]">{admin.metrics.totalRegisteredAccounts}</p>
                </div>
                <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                  <p className="text-xs text-[#777780]">Active Beta Participants</p>
                  <p className="mt-1 text-2xl font-bold text-[#101014]">{admin.metrics.activeBetaParticipants}</p>
                </div>
                <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
                  <p className="text-xs text-[#777780]">Feedback / Bugs</p>
                  <p className="mt-1 text-2xl font-bold text-[#101014]">{admin.metrics.feedbackCount} / {admin.metrics.bugReportCount}</p>
                </div>
                <div className="rounded-3xl border border-[#101014] bg-[#101014] p-5 text-white">
                  <p className="flex items-center gap-1.5 text-xs text-white/70"><BarChart3 className="h-3.5 w-3.5" /> Analytics Events</p>
                  <p className="mt-1 text-2xl font-bold text-[#B6F184]">{admin.metrics.analyticsEventCount}</p>
                </div>
              </div>

              <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[#101014]">Create Beta Invitation (Hashed Token)</h2>
                <form onSubmit={createInvite} className="flex flex-col gap-2 sm:flex-row">
                  <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="tester@example.com" className="h-10 flex-1 rounded-xl border border-[#E8E8E3] px-3 text-sm" required />
                  <Button type="submit" variant="accent">Generate Invite</Button>
                </form>
                {createdToken && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                    <strong>One-time token (copy now — not stored in plaintext):</strong>
                    <code className="mt-1 block break-all font-mono">{createdToken}</code>
                  </div>
                )}
                <div className="divide-y divide-[#E8E8E3] text-xs">
                  {admin.invitations.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-semibold text-[#101014]">{inv.email}</p>
                        <p className="text-[#777780]">{inv.status} · expires {inv.expiresAt.slice(0, 10)}</p>
                      </div>
                      {inv.status === "pending" && (
                        <Button size="sm" variant="outline" onClick={() => revokeInvite(inv.id)}>Revoke</Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
