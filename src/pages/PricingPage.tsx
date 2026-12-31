import React from "react";
import { Link } from "react-router-dom";
import { Check, Info } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import { DemoModeBanner } from "@/components/common/brand";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PLAN_DEFINITIONS } from "@/config/app";

export default function PricingPage() {
  const plans = Object.values(PLAN_DEFINITIONS);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <DemoModeBanner compact />
      <PublicHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <Badge variant="warning">Phase 0 Subscription Architecture</Badge>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0f294a] sm:text-4xl">
            Proposed SOLVIA AI Plans
          </h1>
          <p className="mt-3 text-sm text-slate-600 sm:text-base">
            Designed to remain accessible for Filipino individuals and microbusinesses on
            low-cost Cloudflare infrastructure. Live payments are disabled in Phase 0.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {plans.map((plan) => (
            <Card
              key={plan.id}
              className={plan.id === "business_solo" ? "border-[#0f294a]" : ""}
            >
              <CardContent className="flex h-full flex-col p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900">{plan.name}</h2>
                  <Badge variant={plan.id === "business_solo" ? "navy" : "default"}>
                    {plan.badge}
                  </Badge>
                </div>
                <p className="mt-3 text-2xl font-bold text-[#0f294a]">{plan.priceLabel}</p>
                <p className="mt-2 text-sm text-slate-600">{plan.description}</p>
                <ul className="mt-5 flex-1 space-y-2.5 text-sm text-slate-700">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link to="/app/settings/usage" className="mt-6 block">
                  <Button
                    variant={plan.id === "business_solo" ? "primary" : "outline"}
                    className="w-full"
                  >
                    Preview Plan Limits in App
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-blue-200/80 bg-blue-50/70 p-4 text-xs text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p>
            No credit card or e-wallet is charged in Phase 0. Plan switching inside
            Settings only updates your simulated Demo Mode quota preview.
          </p>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
