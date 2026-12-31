const viteEnv =
  typeof import.meta !== "undefined" && import.meta.env
    ? (import.meta.env as Record<string, string | undefined>)
    : {};

export const APP_CONFIG = {
  name: viteEnv.VITE_APP_NAME || "SOLVIA AI",
  tagline: "One AI Assistant. A Simpler Everyday Life.",
  valueProposition:
    "Tell the AI what happened. SOLVIA organizes it, explains it and helps you decide what to do next.",
  defaultTimezone: viteEnv.VITE_DEFAULT_TIMEZONE || "Asia/Manila",
  defaultCurrency: viteEnv.VITE_DEFAULT_CURRENCY || "PHP",
  defaultCountry: "Philippines",
  turnstileSiteKey: viteEnv.VITE_TURNSTILE_SITE_KEY || "1x00000000000000000000AA",
  supportedLanguages: [
    { code: "en", label: "English", nativeLabel: "English" },
    { code: "fil", label: "Filipino", nativeLabel: "Filipino" },
    { code: "taglish", label: "Taglish", nativeLabel: "Taglish (Mixed)" },
  ] as const,
  allowedUploadMimeTypes: [
    "application/pdf",
    "image/jpeg",
    "image/png",
  ] as const,
  allowedUploadExtensions: [".pdf", ".jpg", ".jpeg", ".png"] as const,
  maxUploadBytes: 10 * 1024 * 1024, // 10 MB
} as const;

export function isDemoMode(): boolean {
  return viteEnv.VITE_DEMO_MODE !== "false";
}

export const PLAN_DEFINITIONS = {
  free: {
    id: "free",
    name: "Free",
    monthlyPricePhp: 0,
    priceLabel: "₱0 / month",
    badge: "Starter",
    description:
      "Essential personal organization with limited AI assistance and private R2 document uploads.",
    limits: {
      aiRequestsPerMonth: 50,
      documentsPerMonth: 10,
      workspaces: 1,
    },
    features: [
      "Personal Desk workspace (Cloudflare D1 isolated)",
      "Up to 50 AI requests / month (proposed)",
      "Basic tasks, reminders & expense notes",
      "Up to 10 private R2 document uploads / month",
      "English, Filipino & Taglish support",
    ],
  },
  personal_plus: {
    id: "personal_plus",
    name: "Personal Plus",
    monthlyPricePhp: 99,
    priceLabel: "Proposed ₱99 / month",
    badge: "Personal",
    description:
      "Expanded Workers AI assistance, more document processing, and deeper personal organization.",
    limits: {
      aiRequestsPerMonth: 400,
      documentsPerMonth: 100,
      workspaces: 2,
    },
    features: [
      "Everything in Free",
      "Up to 400 AI requests / month (proposed)",
      "Up to 100 private R2 document uploads / month",
      "Priority document summaries & categorization",
      "Personal data export tools",
    ],
  },
  business_solo: {
    id: "business_solo",
    name: "Business Solo",
    monthlyPricePhp: 249,
    priceLabel: "Proposed ₱249 / month",
    badge: "Small Business",
    description:
      "Built for microbusinesses, online sellers, food stalls, and independent service providers.",
    limits: {
      aiRequestsPerMonth: 1200,
      documentsPerMonth: 300,
      workspaces: 3,
    },
    features: [
      "Separate Personal Desk + Business Desk",
      "Sales, expenses, inventory & customer records",
      "AI transaction drafting with manual confirmation",
      "Daily & weekly recorded summaries",
      "Up to 1,200 AI requests / month (proposed)",
    ],
  },
} as const;

export type PlanId = keyof typeof PLAN_DEFINITIONS;
