import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Gauge, Layers, Lock, Shield, Sliders, User } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

const SETTINGS_CARDS = [
  {
    href: "/app/settings/profile",
    icon: User,
    title: "User Profile",
    description:
      "Update your full name, display name, private R2 profile image, country, and regional defaults.",
  },
  {
    href: "/app/settings/preferences",
    icon: Sliders,
    title: "Preferences",
    description:
      "Configure preferred language (English / Filipino), currency (PHP), timezone, and theme (Light / Dark / System).",
  },
  {
    href: "/app/workspaces",
    icon: Layers,
    title: "Workspaces",
    description:
      "Create multiple Business workspaces, switch active desks, edit settings, or archive/restore workspaces.",
  },
  {
    href: "/app/settings/security",
    icon: Lock,
    title: "Security & Sessions",
    description:
      "Change password, view active sessions, inspect Cloudflare tenant isolation, and sign out.",
  },
  {
    href: "/app/settings/privacy",
    icon: Shield,
    title: "Privacy & Data Controls",
    description:
      "Review AI data-processing disclosures, export your workspace data as JSON, or request account deletion.",
  },
  {
    href: "/app/settings/usage",
    icon: Gauge,
    title: "Usage, Plans & Cloudflare Bindings",
    description:
      "Monitor AI usage, preview proposed PHP plans, and inspect live D1, R2, KV, Queues, and Workers AI bindings.",
  },
];

export default function SettingsHubPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your profile, workspaces, security, privacy, and Cloudflare stack status.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {SETTINGS_CARDS.map((item) => (
          <Link key={item.href} to={item.href}>
            <Card className="h-full transition-colors hover:border-[#0f294a]/40">
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#0f294a]">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-base font-semibold text-slate-900">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#0f294a]">
                  Open <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
