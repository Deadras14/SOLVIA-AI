import React, { useEffect, useState } from "react";
import { CheckCircle2, Sliders } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import type { LanguageCode } from "@/types/domain";

export default function SettingsPreferencesPage() {
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [currency, setCurrency] = useState("PHP");
  const [timezone, setTimezone] = useState("Asia/Manila");
  const [theme, setTheme] = useState<"light" | "dark" | "system">("system");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/preferences", {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as {
          preferences?: {
            language?: LanguageCode;
            currency?: string;
            timezone?: string;
            theme?: "light" | "dark" | "system";
          };
        } | null;
        const prefs = data?.preferences;
          if (!prefs) return;
          if (prefs.language) setLanguage(prefs.language);
          if (prefs.currency) setCurrency(prefs.currency);
          if (prefs.timezone) setTimezone(prefs.timezone);
          if (prefs.theme) setTheme(prefs.theme);
        }
      )
      .catch(() => null);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({ language, currency, timezone, theme }),
      });
      if (!res.ok) {
        setError("Could not save preferences.");
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">Preferences</h1>
        <p className="mt-1 text-sm text-slate-600">
          Customize your language, currency, timezone, and theme stored in Cloudflare D1.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sliders className="h-4 w-4 text-blue-600" />
            Application Preferences
          </CardTitle>
          <CardDescription>
            Defaults for the Philippines: English, PHP (₱), Asia/Manila.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Preferred language
              </label>
              <Select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              >
                <option value="en">English</option>
                <option value="fil">Filipino</option>
                <option value="taglish">Taglish (Mixed)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Preferred currency
              </label>
              <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="PHP">PHP (₱ Philippine Peso)</option>
                <option value="USD">USD ($ US Dollar)</option>
                <option value="SGD">SGD (S$ Singapore Dollar)</option>
                <option value="EUR">EUR (€ Euro)</option>
                <option value="GBP">GBP (£ British Pound)</option>
                <option value="AUD">AUD (A$ Australian Dollar)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Timezone
              </label>
              <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                <option value="Asia/Manila">Asia/Manila (PHT, UTC+8)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+8)</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York (EST/EDT)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Theme</label>
              <Select
                value={theme}
                onChange={(e) => setTheme(e.target.value as "light" | "dark" | "system")}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </Select>
            </div>

            {error && (
              <p className="sm:col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Preferences"}
              </Button>
              {saved && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Saved to Cloudflare D1
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
