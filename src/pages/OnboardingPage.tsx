import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Coins,
  Globe,
  Layers,
  Sparkles,
  User,
} from "lucide-react";
import { BrandLogo, DemoModeBanner } from "@/components/common/brand";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import type { LanguageCode } from "@/types/domain";

const COUNTRIES = [
  { name: "Philippines", code: "PH", currency: "PHP" },
  { name: "Singapore", code: "SG", currency: "SGD" },
  { name: "United States", code: "US", currency: "USD" },
  { name: "United Kingdom", code: "GB", currency: "GBP" },
  { name: "Australia", code: "AU", currency: "AUD" },
];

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

export default function OnboardingPage() {
  const navigate = useNavigate();
  const { completeOnboarding } = useWorkspace();

  const [step, setStep] = useState(1);
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [country, setCountry] = useState("Philippines");
  const [countryCode, setCountryCode] = useState("PH");
  const [currency, setCurrency] = useState("PHP");
  const [workspaceChoice, setWorkspaceChoice] = useState<"personal" | "business" | "both">(
    "both"
  );
  const [businessName, setBusinessName] = useState("");
  const [businessCategory, setBusinessCategory] = useState<string>("Food and beverage");
  const [businessCountryCode, setBusinessCountryCode] = useState("PH");
  const [businessCurrency, setBusinessCurrency] = useState("PHP");
  const [businessDescription, setBusinessDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Resume saved onboarding progress from D1
  useEffect(() => {
    fetch("/api/onboarding", {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as {
          onboarding?: {
            step?: number;
            completed?: boolean;
            language?: LanguageCode;
            country?: string;
            countryCode?: string;
            currency?: string;
            draft?: {
              workspaceChoice?: "personal" | "business" | "both";
              businessName?: string;
              businessCategory?: string;
              businessDescription?: string;
            } | null;
          };
        } | null;
        const onb = data?.onboarding;
          if (!onb) return;
          if (onb.step && onb.step >= 1 && onb.step < 8 && !onb.completed) {
            setStep(onb.step);
          }
          if (onb.language) setLanguage(onb.language);
          if (onb.country) setCountry(onb.country);
          if (onb.countryCode) setCountryCode(onb.countryCode);
          if (onb.currency) setCurrency(onb.currency);
          if (onb.draft?.workspaceChoice) setWorkspaceChoice(onb.draft.workspaceChoice);
          if (onb.draft?.businessName) setBusinessName(onb.draft.businessName);
          if (onb.draft?.businessCategory) setBusinessCategory(onb.draft.businessCategory);
          if (onb.draft?.businessDescription)
            setBusinessDescription(onb.draft.businessDescription);
        }
      )
      .catch(() => null);
  }, []);

  async function saveProgress(nextStepNumber: number, completed = false) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({
          step: nextStepNumber,
          completed,
          language,
          country,
          countryCode,
          currency,
          workspaceChoice,
          businessName: businessName || undefined,
          businessCategory,
          businessCountryCode,
          businessCurrency,
          businessDescription: businessDescription || undefined,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error || "Could not save onboarding progress.");
        return false;
      }
      return true;
    } catch {
      return true; // Allow local demo continuation
    } finally {
      setSaving(false);
    }
  }

  async function handleNext() {
    setError(null);
    if (step === 7 && !businessName.trim()) {
      setError("Please enter your business name to continue.");
      return;
    }

    let target = step + 1;
    if (step === 5 && workspaceChoice === "business") target = 7;
    if (step === 6 && workspaceChoice === "personal") target = 8;

    const ok = await saveProgress(target, target === 8);
    if (!ok) return;
    setStep(Math.min(8, target));
  }

  function handleBack() {
    setError(null);
    if (step === 7 && workspaceChoice === "business") {
      setStep(5);
      return;
    }
    if (step === 8 && workspaceChoice === "personal") {
      setStep(6);
      return;
    }
    setStep((s) => Math.max(1, s - 1));
  }

  function finish() {
    completeOnboarding({
      preferredLanguage: language,
      country,
      workspaceChoice,
      businessName: businessName || "My Business Desk",
      businessType: businessCategory,
      businessCurrency,
      businessLanguage: language,
    });
    navigate("/app");
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7]">
      <DemoModeBanner compact />
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10">
        <div className="mb-6 flex items-center justify-between">
          <BrandLogo />
          <span className="text-xs font-medium text-slate-500">Step {step} of 8</span>
        </div>

        <div className="mb-6 h-1.5 w-full overflow-hidden rounded-full bg-[#E8E8E3]">
          <div
            className="h-full rounded-full bg-[#101014] transition-all duration-300"
            style={{ width: `${(step / 8) * 100}%` }}
          />
        </div>

        <Card className="shadow-sm">
          <CardContent className="p-6 sm:p-8">
            {step === 1 && (
              <div className="space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0f294a] text-white">
                  <Sparkles className="h-6 w-6 text-sky-300" />
                </div>
                <h1 className="text-2xl font-bold text-[#0f294a]">Welcome to SOLVIA AI.</h1>
                <p className="text-sm leading-relaxed text-slate-600">
                  Let&apos;s organize your everyday life and make managing your work easier.
                </p>
                <p className="text-xs text-slate-500">
                  Your progress is saved automatically so you can resume anytime.
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <h1 className="text-xl font-bold text-slate-900">Preferred language</h1>
                <p className="text-sm text-slate-600">
                  Choose your interface and assistant language. You can change this later in
                  Preferences.
                </p>
                <div className="grid gap-3">
                  {[
                    { code: "en" as const, title: "English", sub: "English interface & AI responses" },
                    { code: "fil" as const, title: "Filipino", sub: "Natural na Filipino responses" },
                  ].map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setLanguage(opt.code)}
                      className={`flex items-center justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        language === opt.code
                          ? "border-[#0f294a] bg-blue-50/50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                        <p className="text-xs text-slate-500">{opt.sub}</p>
                      </div>
                      {language === opt.code && (
                        <CheckCircle2 className="h-5 w-5 text-[#0f294a]" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[#0f294a]">
                  <Globe className="h-5 w-5" />
                  <h1 className="text-xl font-bold text-slate-900">Select your country</h1>
                </div>
                <p className="text-sm text-slate-600">
                  Defaults to Philippines (Asia/Manila), ready for international expansion.
                </p>
                <Select
                  value={countryCode}
                  onChange={(e) => {
                    const match = COUNTRIES.find((c) => c.code === e.target.value);
                    if (match) {
                      setCountryCode(match.code);
                      setCountry(match.name);
                      setCurrency(match.currency);
                      setBusinessCountryCode(match.code);
                      setBusinessCurrency(match.currency);
                    }
                  }}
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[#0f294a]">
                  <Coins className="h-5 w-5" />
                  <h1 className="text-xl font-bold text-slate-900">Preferred currency</h1>
                </div>
                <p className="text-sm text-slate-600">
                  For the Philippines, SOLVIA defaults to Philippine Peso (PHP ₱).
                </p>
                <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="PHP">PHP (₱) — Philippine Peso</option>
                  <option value="USD">USD ($) — US Dollar</option>
                  <option value="SGD">SGD (S$) — Singapore Dollar</option>
                  <option value="EUR">EUR (€) — Euro</option>
                  <option value="GBP">GBP (£) — British Pound</option>
                  <option value="AUD">AUD (A$) — Australian Dollar</option>
                </Select>
              </div>
            )}

            {step === 5 && (
              <div className="space-y-4">
                <h1 className="text-xl font-bold text-slate-900">Choose your workspaces</h1>
                <p className="text-sm text-slate-600">
                  Personal Desk and Business Desk stay strictly isolated in Cloudflare D1.
                </p>
                <div className="grid gap-3">
                  {[
                    {
                      id: "personal" as const,
                      icon: User,
                      title: "Personal Desk",
                      desc: "Tasks, reminders, private documents, and personal expense tracking.",
                    },
                    {
                      id: "business" as const,
                      icon: Briefcase,
                      title: "Business Desk",
                      desc: "Sales, operating expenses, inventory, customer notes, and daily/weekly summaries.",
                    },
                    {
                      id: "both" as const,
                      icon: Layers,
                      title: "Both Personal and Business",
                      desc: "Keep your household life and small business organized in separate desks.",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWorkspaceChoice(opt.id)}
                      className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        workspaceChoice === opt.id
                          ? "border-[#0f294a] bg-blue-50/50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <opt.icon className="mt-0.5 h-5 w-5 shrink-0 text-[#0f294a]" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                        <p className="text-xs text-slate-500">{opt.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {step === 6 && (
              <div className="space-y-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-[#0f294a]">
                  <User className="h-5 w-5" />
                </div>
                <h1 className="text-xl font-bold text-slate-900">Your Personal Desk</h1>
                <p className="text-sm text-slate-600">
                  SOLVIA will create (or reuse) your single default <strong>Personal Desk</strong>{" "}
                  with you as the owner, configured for {country} ({currency}).
                </p>
              </div>
            )}

            {step === 7 && (
              <div className="space-y-4">
                <h1 className="text-xl font-bold text-slate-900">Set up your Business Desk</h1>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Business name
                    </label>
                    <Input
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g., Kapehan ni Maria"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Business category
                    </label>
                    <Select
                      value={businessCategory}
                      onChange={(e) => setBusinessCategory(e.target.value)}
                    >
                      {BUSINESS_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Country
                      </label>
                      <Select
                        value={businessCountryCode}
                        onChange={(e) => setBusinessCountryCode(e.target.value)}
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Currency
                      </label>
                      <Select
                        value={businessCurrency}
                        onChange={(e) => setBusinessCurrency(e.target.value)}
                      >
                        <option value="PHP">PHP (₱)</option>
                        <option value="USD">USD ($)</option>
                        <option value="SGD">SGD (S$)</option>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Business description (optional)
                    </label>
                    <Textarea
                      rows={2}
                      value={businessDescription}
                      onChange={(e) => setBusinessDescription(e.target.value)}
                      placeholder="Short note about what your business sells or offers"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 8 && (
              <div className="space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h1 className="text-xl font-bold text-slate-900">
                  Your SOLVIA workspace is ready.
                </h1>
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  <p>
                    <strong>Language:</strong> {language === "fil" ? "Filipino" : "English"}
                  </p>
                  <p>
                    <strong>Country &amp; Currency:</strong> {country} ({currency})
                  </p>
                  <p>
                    <strong>Workspaces:</strong>{" "}
                    {workspaceChoice === "both"
                      ? `Personal Desk + ${businessName || "Business Desk"}`
                      : workspaceChoice === "business"
                      ? businessName || "Business Desk"
                      : "Personal Desk"}
                  </p>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
              {step > 1 ? (
                <Button variant="outline" onClick={handleBack} disabled={saving}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
              ) : (
                <span />
              )}

              {step < 8 ? (
                <Button onClick={handleNext} disabled={saving}>
                  {saving ? "Saving..." : "Continue"}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button onClick={finish}>
                  Go to Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
