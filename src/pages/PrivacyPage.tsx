import React from "react";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <PublicHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
        <Badge variant="warning">Draft Placeholder — Pending Legal Review</Badge>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0f294a]">
          SOLVIA AI Privacy Policy
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Phase 0 Cloudflare Foundation Draft · Not yet reviewed by legal counsel.
        </p>

        <Card className="mt-6">
          <CardContent className="space-y-6 p-6 text-sm leading-relaxed text-slate-700">
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                1. Data Minimization &amp; Sensitive Data Exclusion
              </h2>
              <p className="mt-2">
                SOLVIA AI collects only the minimum account and workspace information
                required for personal and small-business organization. Do not upload
                government IDs, medical records, bank credentials, or unrelated sensitive
                personal data in Phase 0.
              </p>
            </section>
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                2. Tenant &amp; Workspace Isolation on Cloudflare D1
              </h2>
              <p className="mt-2">
                Because Cloudflare D1 does not use PostgreSQL Row Level Security, every
                protected Worker API request authenticates the user via Better Auth,
                verifies workspace membership in D1, and scopes all SQL queries strictly
                to the authorized workspace ID.
              </p>
            </section>
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                3. Private R2 Document Storage &amp; Workers AI Processing
              </h2>
              <p className="mt-2">
                Uploaded documents are stored in a private Cloudflare R2 bucket and are
                never exposed via public URLs. Common contact patterns (emails and
                Philippine mobile numbers) are redacted before external or Workers AI
                inference.
              </p>
            </section>
          </CardContent>
        </Card>
      </main>
      <PublicFooter />
    </div>
  );
}
