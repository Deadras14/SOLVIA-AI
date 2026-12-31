import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Download, Shield, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/features/workspaces/workspace-context";

export default function SettingsPrivacyPage() {
  const { state, logAudit } = useWorkspace();
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [deleteRequested, setDeleteRequested] = useState(false);

  function handleExportData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      mode: "phase_0_cloudflare_demo",
      profile: state.user,
      workspaces: state.workspaces,
      tasks: state.tasks,
      reminders: state.reminders,
      personalExpenses: state.personalExpenses,
      businessTransactions: state.businessTransactions,
      products: state.products,
      customers: state.customers,
      documents: state.documents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "solvia-workspace-export.json";
    a.click();
    URL.revokeObjectURL(url);

    logAudit("privacy.data_export", "User exported workspace data JSON");
    setExportNotice("Your workspace export (solvia-workspace-export.json) has been downloaded.");
  }

  function handleAccountDeletionRequest() {
    logAudit(
      "privacy.account_deletion_requested",
      "User submitted account deletion request (Phase 0 Demo)"
    );
    setDeleteRequested(true);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">
          Privacy &amp; Data Controls
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Control how your data is processed on Cloudflare, exported, and removed.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Shield className="h-4 w-4 text-blue-600" />
            AI Data-Processing Disclosure
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs leading-relaxed text-slate-600">
          <p>
            • Personal Desk and Business Desk records are strictly separated in Cloudflare
            D1 via Worker-side authorization guards.
          </p>
          <p>
            • Common contact PII (emails and Philippine mobile numbers) is redacted before
            sending prompts to Cloudflare Workers AI or any configured external AI model.
          </p>
          <p>
            • Private transaction and document data is never stored in Cloudflare KV as a
            primary database.
          </p>
          <div className="pt-1">
            <Link to="/privacy" className="font-semibold text-[#0f294a] underline">
              Read Draft Privacy Policy
            </Link>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Data Export Request</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-slate-600">
            <p>Download a JSON copy of your profile, workspaces, tasks, and records.</p>
            <Button size="sm" variant="outline" onClick={handleExportData}>
              <Download className="h-4 w-4" />
              Export My Data (JSON)
            </Button>
            {exportNotice && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                {exportNotice}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Document &amp; Account Deletion</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-slate-600">
            <p>
              Delete individual R2 documents anytime in Documents, or log an account
              deletion request below.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link to="/app/documents">
                <Button size="sm" variant="outline">
                  Manage R2 Documents
                </Button>
              </Link>
              <Button
                size="sm"
                variant="danger"
                onClick={handleAccountDeletionRequest}
                disabled={deleteRequested}
              >
                <Trash2 className="h-4 w-4" />
                {deleteRequested ? "Deletion Request Logged" : "Request Account Deletion"}
              </Button>
            </div>
            {deleteRequested && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                Your account deletion request has been logged in the audit trail.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
