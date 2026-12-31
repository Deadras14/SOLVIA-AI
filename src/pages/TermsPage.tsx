import React from "react";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <PublicHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
        <Badge variant="warning">Draft Placeholder — Pending Legal Review</Badge>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0f294a]">
          SOLVIA AI Terms of Service
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Phase 0 Cloudflare Foundation Draft · Not yet reviewed by legal counsel.
        </p>

        <Card className="mt-6">
          <CardContent className="space-y-6 p-6 text-sm leading-relaxed text-slate-700">
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                1. Purpose of SOLVIA AI
              </h2>
              <p className="mt-2">
                SOLVIA AI is a personal and small-business organization assistant. You are
                responsible for reviewing and confirming all records before relying on them.
              </p>
            </section>
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                2. No Official Accounting, Tax, Legal, or Medical Advice
              </h2>
              <p className="mt-2">
                Sales-minus-recorded-expenses summaries are informational only and are not
                accounting profit, net income, official BIR tax invoices, legal advice,
                medical advice, or investment advice.
              </p>
            </section>
            <section>
              <h2 className="text-base font-semibold text-slate-900">
                3. Confirmation Required Before Saving AI Drafts
              </h2>
              <p className="mt-2">
                SOLVIA requires your explicit confirmation before saving AI-drafted sales,
                expenses, or tasks.
              </p>
            </section>
          </CardContent>
        </Card>
      </main>
      <PublicFooter />
    </div>
  );
}
