import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Lock, Upload, User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import type { LanguageCode } from "@/types/domain";

export default function SettingsProfilePage() {
  const { state, updateProfile } = useWorkspace();
  const fileRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState(state.user.fullName);
  const [displayName, setDisplayName] = useState(state.user.fullName);
  const [email, setEmail] = useState(state.user.email);
  const [country, setCountry] = useState("Philippines");
  const [countryCode, setCountryCode] = useState("PH");
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [currency, setCurrency] = useState("PHP");
  const [timezone, setTimezone] = useState("Asia/Manila");
  const [hasAvatar, setHasAvatar] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile", {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as {
          profile?: {
            fullName?: string;
            displayName?: string;
            email?: string;
            country?: string;
            countryCode?: string;
            language?: LanguageCode;
            currency?: string;
            timezone?: string;
            avatarUrl?: string | null;
          };
        } | null;
        const p = data?.profile;
          if (!p) return;
          if (p.fullName) setFullName(p.fullName);
          if (p.displayName) setDisplayName(p.displayName);
          if (p.email) setEmail(p.email);
          if (p.country) setCountry(p.country);
          if (p.countryCode) setCountryCode(p.countryCode);
          if (p.language) setLanguage(p.language);
          if (p.currency) setCurrency(p.currency);
          if (p.timezone) setTimezone(p.timezone);
          setHasAvatar(Boolean(p.avatarUrl));
        }
      )
      .catch(() => null);
  }, []);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({
          fullName,
          displayName,
          country,
          countryCode,
          language,
          currency,
          timezone,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Could not update profile.");
        return;
      }
      updateProfile({ fullName, preferredLanguage: language, country, currency, timezone });
      setSavedNotice("Profile saved to Cloudflare D1.");
      setTimeout(() => setSavedNotice(null), 3000);
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
        body: formData,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Could not upload profile image.");
        return;
      }
      setHasAvatar(true);
      setSavedNotice("Profile image uploaded privately to Cloudflare R2.");
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f294a]">User Profile</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your identity, regional defaults, and private profile image.
          </p>
        </div>
        <Link to="/app/workspaces">
          <Button size="sm" variant="outline">
            Manage Workspaces
          </Button>
        </Link>
      </div>

      {/* Private Profile Image (R2) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Profile Image (Private Cloudflare R2)</CardTitle>
          <CardDescription>
            Validated JPG, PNG, or WebP under 2 MB. Served only through authenticated Worker
            routes — never public bucket URLs.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0f294a] text-white">
            <User className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarUpload}
              className="hidden"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={uploadingAvatar}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {uploadingAvatar
                ? "Uploading..."
                : hasAvatar
                ? "Replace Profile Image"
                : "Upload Profile Image"}
            </Button>
            <p className="flex items-center gap-1 text-[11px] text-slate-500">
              <Lock className="h-3 w-3" />
              {hasAvatar ? "Private avatar stored in R2" : "No custom image uploaded yet"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Personal Details &amp; Regional Defaults</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Full name
              </label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={saving}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Display name
              </label>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Email address (requires verified email-change workflow)
              </label>
              <Input value={email} disabled />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Country</label>
              <Select
                value={countryCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setCountryCode(code);
                  const names: Record<string, string> = {
                    PH: "Philippines",
                    SG: "Singapore",
                    US: "United States",
                    GB: "United Kingdom",
                    AU: "Australia",
                  };
                  setCountry(names[code] || code);
                }}
              >
                <option value="PH">Philippines (PH)</option>
                <option value="SG">Singapore (SG)</option>
                <option value="US">United States (US)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="AU">Australia (AU)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Preferred language
              </label>
              <Select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              >
                <option value="en">English</option>
                <option value="fil">Filipino</option>
                <option value="taglish">Taglish</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Preferred currency
              </label>
              <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="PHP">PHP (₱)</option>
                <option value="USD">USD ($)</option>
                <option value="SGD">SGD (S$)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
                <option value="AUD">AUD (A$)</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Timezone</label>
              <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                <option value="Asia/Manila">Asia/Manila (PHT, UTC+8)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+8)</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York</option>
              </Select>
            </div>

            {error && (
              <p className="sm:col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Profile"}
              </Button>
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {savedNotice}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
