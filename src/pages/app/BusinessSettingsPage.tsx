import React, { useEffect, useState } from "react";
import { Save, ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBlock, Field, LoadingBlock, SectionCard } from "@/features/personal/ui";
import { BusinessLayout } from "@/features/business/BusinessLayout";
import { useBusiness } from "@/features/business/context";
import { useBusinessData } from "@/features/business/use-business";
import { BusinessNotice, type BusinessFlash } from "@/features/business/BusinessNotice";
import { inputClass } from "@/features/business/form-ui";
import { roleLabel } from "@/features/business/labels";
import { bizDate, useBizT } from "@/lib/business/i18n";
import { businessErrorMessage, getSettings, updateSettings } from "@/lib/business/api";

export default function BusinessSettingsPage() {
  const { activeWorkspaceId, reload: reloadWorkspaces } = useBusiness();
  const { language, bt } = useBizT();
  const settings = useBusinessData((ws) => getSettings(ws), []);
  const data = settings.data;

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<BusinessFlash | null>(null);

  useEffect(() => {
    if (data) {
      setName(data.workspace.name);
      setCategory(data.workspace.businessCategory ?? "");
    }
  }, [data]);

  const canEdit = data?.me.role === "owner" || data?.me.role === "admin";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || saving || !name.trim()) return;
    setSaving(true);
    try {
      await updateSettings(activeWorkspaceId, { name: name.trim(), businessCategory: category.trim() || null });
      setFlash({ tone: "success", text: bt("Business settings saved.") });
      settings.reload();
      void reloadWorkspaces();
    } catch (err) {
      setFlash({ tone: "danger", text: businessErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <BusinessLayout
      page="settings"
      title={bt("Business Settings")}
      subtitle={bt("Business profile, team roles, and a summary of the records in this workspace.")}
    >
      <div className="space-y-6">
        <BusinessNotice flash={flash} onDismiss={() => setFlash(null)} />
        {settings.loading ? (
          <LoadingBlock label={bt("Loading settings…")} />
        ) : settings.error ? (
          <ErrorBlock message={settings.error} onRetry={settings.reload} />
        ) : data ? (
          <>
            <SectionCard
              title={bt("Business profile")}
              description={`${data.workspace.currency} · ${data.workspace.timezone} · ${bt("Your role")}: ${roleLabel(data.me.role, bt)}`}
            >
              <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
                <Field label={bt("Business name")}>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={!canEdit}
                    className={inputClass}
                    maxLength={120}
                  />
                </Field>
                <Field label={bt("Business category")}>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    disabled={!canEdit}
                    className={inputClass}
                    maxLength={80}
                  />
                </Field>
                <div className="sm:col-span-2">
                  {canEdit ? (
                    <Button type="submit" disabled={saving || !name.trim()}>
                      <Save className="h-4 w-4" />
                      {saving ? bt("Saving…") : bt("Save changes")}
                    </Button>
                  ) : (
                    <p className="text-xs text-[#777780]">{bt("Only an owner or admin can edit business settings.")}</p>
                  )}
                </div>
              </form>
            </SectionCard>

            <SectionCard title={bt("Team & roles")} description={bt("Full team invitations arrive in a later phase.")}>
              <div className="divide-y divide-[#E8E8E3]">
                {data.members.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Users className="h-4 w-4 shrink-0 text-[#777780]" />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#101014]">{m.name}</p>
                        <p className="truncate text-xs text-[#777780]">
                          {m.email} · {bt("Joined")} {bizDate(m.joinedAt, language)}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#F1F1EC] px-2.5 py-1 text-[11px] font-semibold text-[#4b4b55]">
                      {roleLabel(m.role, bt)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {Object.entries(data.roleCapabilities).map(([role, caps]) => (
                  <div key={role} className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] p-3.5 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-[#101014]">
                      <ShieldCheck className="h-3.5 w-3.5" /> {roleLabel(role, bt)}
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[#4b4b55]">
                      {caps.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard title={bt("Workspace data summary")} description={bt("Counts of records stored in this business workspace.")}>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Object.entries(data.counts).map(([k, v]) => (
                  <div key={k} className="rounded-2xl border border-[#E8E8E3] bg-white px-3.5 py-3">
                    <dt className="text-[11px] font-medium capitalize text-[#777780]">{k.replace(/([A-Z])/g, " $1")}</dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-[#101014]">{v}</dd>
                  </div>
                ))}
              </dl>
            </SectionCard>
          </>
        ) : null}
      </div>
    </BusinessLayout>
  );
}
