import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Archive, ArrowLeft, CheckCircle2, RotateCcw, Shield, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const BUSINESS_CATEGORIES = [
  "Retail",
  "Food and beverage",
  "Online selling",
  "Freelancing",
  "Beauty and wellness",
  "Professional services",
  "Education",
  "Other",
] as const;

interface WorkspaceDetailPayload {
  workspace: {
    id: string;
    name: string;
    type: "personal" | "business";
    businessCategory?: string | null;
    description?: string | null;
    countryCode: string;
    currency: string;
    status: "active" | "archived";
  };
  currentUserRole: "owner" | "admin" | "member";
  isOwner: boolean;
  members: Array<{
    id: string;
    userId: string;
    role: string;
    status: string;
    fullName: string;
    displayName: string;
    email: string;
  }>;
}

export default function WorkspaceSettingsPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<WorkspaceDetailPayload | null>(null);
  const [name, setName] = useState("");
  const [businessCategory, setBusinessCategory] = useState("Other");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState("PHP");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    fetch(`/api/workspaces/${id}`, {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then(async (r) => {
        if (!r.ok) {
          const b = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(b.error || "Unable to load workspace.");
        }
        return r.json() as Promise<WorkspaceDetailPayload>;
      })
      .then((data) => {
        setDetail(data);
        setName(data.workspace.name);
        setBusinessCategory(data.workspace.businessCategory || "Other");
        setDescription(data.workspace.description || "");
        setCurrency(data.workspace.currency || "PHP");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Load error"))
      .finally(() => setLoading(false));
  }, [id]);

  const canEdit =
    detail &&
    detail.workspace.status === "active" &&
    (detail.currentUserRole === "owner" || detail.currentUserRole === "admin");

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !canEdit) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/workspaces/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          ...(detail.workspace.type === "business" ? { businessCategory } : {}),
          description,
          currency,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Could not update workspace.");
        return;
      }
      setNotice("Workspace settings updated.");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveOrRestore() {
    if (!id || !detail?.isOwner) return;
    setSaving(true);
    setError(null);
    const endpoint =
      detail.workspace.status === "archived"
        ? `/api/workspaces/${id}/restore`
        : `/api/workspaces/${id}/archive`;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Could not update archive status.");
        return;
      }
      navigate("/app/workspaces");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading workspace settings...</p>;
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error || "Workspace not found or access denied."}
        </p>
        <Link to="/app/workspaces">
          <Button variant="outline">Back to Workspaces</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/app/workspaces"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0f294a]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Workspaces
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">
            {detail.workspace.name} — Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Your role: <strong className="capitalize">{detail.currentUserRole}</strong>
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant={detail.workspace.type === "business" ? "navy" : "info"}>
            {detail.workspace.type}
          </Badge>
          <Badge variant={detail.workspace.status === "archived" ? "warning" : "success"}>
            {detail.workspace.status}
          </Badge>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Workspace Details</CardTitle>
          <CardDescription>
            {canEdit
              ? "Owners and admins can update workspace metadata."
              : "Read-only view: only workspace owners or admins can edit settings."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Workspace name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!canEdit || saving}
              />
            </div>

            {detail.workspace.type === "business" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Business category
                </label>
                <Select
                  value={businessCategory}
                  onChange={(e) => setBusinessCategory(e.target.value)}
                  disabled={!canEdit || saving}
                >
                  {BUSINESS_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Currency</label>
              <Select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={!canEdit || saving}
              >
                <option value="PHP">PHP (₱)</option>
                <option value="USD">USD ($)</option>
                <option value="SGD">SGD (S$)</option>
                <option value="EUR">EUR (€)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Description
              </label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={!canEdit || saving}
              />
            </div>

            {canEdit && (
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Workspace Settings"}
              </Button>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Membership & Roles Foundation */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Users className="h-4 w-4 text-blue-600" />
            Workspace Members &amp; Roles ({detail.members.length})
          </CardTitle>
          <CardDescription>
            Role-based access foundation (owner, admin, member). Team email invitations are
            scheduled for a future phase.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {detail.members.map((m) => (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs"
            >
              <div>
                <p className="font-semibold text-slate-900">{m.displayName || m.fullName}</p>
                <p className="text-slate-500">{m.email}</p>
              </div>
              <Badge variant={m.role === "owner" ? "navy" : "default"} className="capitalize">
                <Shield className="h-3 w-3" />
                {m.role}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Owner-only Archive / Restore */}
      {detail.isOwner && detail.workspace.type === "business" && (
        <Card className="border-amber-200/80">
          <CardHeader>
            <CardTitle className="text-sm">Workspace Lifecycle</CardTitle>
            <CardDescription>
              Archive a business workspace when it is no longer active. Archived workspaces
              can be restored by the owner.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              size="sm"
              variant={detail.workspace.status === "archived" ? "outline" : "danger"}
              disabled={saving}
              onClick={handleArchiveOrRestore}
            >
              {detail.workspace.status === "archived" ? (
                <>
                  <RotateCcw className="h-4 w-4" />
                  Restore Workspace
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4" />
                  Archive Workspace
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
