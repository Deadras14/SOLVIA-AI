import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, KeyRound, Lock, LogOut, RotateCcw, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { formatManilaDateTime } from "@/lib/utilities/format";

interface SessionItem {
  id: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  expiresAt?: string;
}

export default function SettingsSecurityPage() {
  const navigate = useNavigate();
  const { state, signOutDemo, resetDemoData } = useWorkspace();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwLoading, setPwLoading] = useState(false);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  useEffect(() => {
    fetch("/api/auth/list-sessions", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        if (Array.isArray(raw)) setSessions(raw as SessionItem[]);
      })
      .catch(() => null);
  }, []);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPwError("New password must be at least 8 characters and include letters and numbers.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError("New passwords do not match.");
      return;
    }

    setPwLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        }),
      });
      if (!res.ok) {
        setPwError(
          "Could not change password. Ensure you are signed into a registered Better Auth account and your current password is correct."
        );
        return;
      }
      setPwSuccess("Password updated and other sessions rotated.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/sign-out", {
      method: "POST",
      credentials: "include",
    }).catch(() => null);
    signOutDemo();
    navigate("/");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">
          Security &amp; Sessions
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Change your password, review active sessions, and inspect Cloudflare tenant
          security controls.
        </p>
      </div>

      {/* Change Password */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <KeyRound className="h-4 w-4 text-blue-600" />
            Change Password
          </CardTitle>
          <CardDescription>
            Updates your Better Auth credentials in Cloudflare D1 and revokes other active
            sessions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="grid gap-3 sm:grid-cols-3">
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              disabled={pwLoading}
              required
            />
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars)"
              disabled={pwLoading}
              required
            />
            <Input
              type="password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Confirm new password"
              disabled={pwLoading}
              required
            />
            {pwError && (
              <p className="sm:col-span-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {pwError}
              </p>
            )}
            {pwSuccess && (
              <p className="sm:col-span-3 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                {pwSuccess}
              </p>
            )}
            <div className="sm:col-span-3">
              <Button type="submit" size="sm" disabled={pwLoading}>
                {pwLoading ? "Updating..." : "Update Password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Active Sessions & Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Active Sessions &amp; Cloudflare Security
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-slate-700">
          {sessions.length > 0 ? (
            sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {s.userAgent || "Browser Session"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    IP: {s.ipAddress || "local"} · Expires:{" "}
                    {s.expiresAt ? formatManilaDateTime(s.expiresAt) : "7 days"}
                  </p>
                </div>
                <Badge variant="success">Active</Badge>
              </div>
            ))
          ) : (
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
              <span>Current Session (Local Demo Mode / Better Auth D1 ready)</span>
              <Badge variant="info">Active</Badge>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <Link to="/forgot-password">
              <Button size="sm" variant="outline">
                <Lock className="h-3.5 w-3.5" />
                Password Recovery
              </Button>
            </Link>
            <Button size="sm" variant="outline" onClick={() => resetDemoData()}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo Data
            </Button>
            <Button size="sm" variant="danger" onClick={handleSignOut}>
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Recent Audit Log ({state.auditLogs.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {state.auditLogs.slice(0, 10).map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
            >
              <div>
                <span className="font-mono text-[11px] font-semibold text-[#0f294a]">
                  {log.action}
                </span>
                <p className="mt-0.5 text-slate-700">{log.summary}</p>
              </div>
              <span className="text-[11px] text-slate-400">
                {formatManilaDateTime(log.createdAt)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
