import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Globe,
  Lock,
  MessageSquare,
  Package,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PLAN_DEFINITIONS } from "@/config/app";

const FAQ_ITEMS = [
  {
    q: "What is SOLVIA AI?",
    a: "SOLVIA AI is a personal and small-business AI workspace that helps you organize tasks, understand uploaded documents, and keep simple business records in one place.",
  },
  {
    q: "How does the AI assistant work?",
    a: "Tell SOLVIA what happened or what you need in plain language. It streams structured responses, checklists, and proposed plans — and always asks for your review before saving consequential actions.",
  },
  {
    q: "What is Personal Desk?",
    a: "Personal Desk is your private everyday workspace for tasks, reminders, personal expenses, documents, and personal AI conversations.",
  },
  {
    q: "What is Business Desk?",
    a: "Business Desk is a strictly separated workspace for microbusinesses, online sellers, food stalls, and freelancers to log sales, operating expenses, inventory, customer notes, and daily/weekly recorded summaries.",
  },
  {
    q: "Can I upload documents?",
    a: "Yes. You can upload PDFs, JPEGs, and PNGs (up to 10 MB and 10 PDF pages) to private Cloudflare R2 storage, review AI-extracted fields side-by-side with the preview, edit anything inaccurate, and get plain-language explanations.",
  },
  {
    q: "Does SOLVIA support Filipino?",
    a: "Yes. SOLVIA supports English, Filipino, and natural Taglish with automatic language detection and explicit language preference controls.",
  },
  {
    q: "Is my data private?",
    a: "Yes. Personal Desk and Business Desk are strictly isolated on the server in Cloudflare D1. Documents are stored in private Cloudflare R2 buckets, never publicly exposed, and uploaded files are never used to train AI models.",
  },
  {
    q: "Is SOLVIA free?",
    a: "SOLVIA includes a proposed Free tier for essential personal organization. Paid Personal Plus (proposed ₱99/month) and Business Solo (proposed ₱249/month) plans are preview-only in the current early-access phase with no live billing.",
  },
  {
    q: "Can I cancel a subscription?",
    a: "Once live billing launches in a future phase, subscriptions will be cancellable anytime without lock-in. Currently, no credit cards or e-wallets are charged.",
  },
  {
    q: "Which devices are supported?",
    a: "SOLVIA is a responsive web application (PWA-ready) that works on mobile phones, tablets, and desktop browsers, including mobile camera capture for receipts and documents.",
  },
];

const COMPARISON_ROWS = [
  {
    area: "Organizing documents",
    manual: "Photos scattered across gallery, chat apps, and folders with manual re-typing.",
    solvia: "Private R2 document library with side-by-side preview, extracted fields, and search.",
  },
  {
    area: "Preparing task lists",
    manual: "Sticky notes and mental reminders that are easy to miss before due dates.",
    solvia: "Ask SOLVIA in English, Filipino, or Taglish to draft prioritized checklists and plans.",
  },
  {
    area: "Reviewing expenses",
    manual: "Mixing household receipts with business supplies in a single notebook.",
    solvia: "Strictly isolated Personal Desk and Business Desk records categorized in PHP (₱).",
  },
  {
    area: "Summarizing information",
    manual: "Reading long bills, notices, and invoices line-by-line to find dates and amounts.",
    solvia: "One-click plain-language document explanation in Simple English, Filipino, or Taglish.",
  },
];

export default function LandingPage() {
  const [activeDemoTab, setActiveDemoTab] = useState<"personal" | "business" | "documents">(
    "personal"
  );
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7] text-[#101014]">
      {/* SECTION A — Announcement Bar */}
      <div className="border-b border-[#1B1B22] bg-[#101014] px-4 py-2.5 text-center text-xs text-[#FAFAF7]">
        <span className="inline-flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#B6F184]" />
          <span>Your smarter everyday workspace starts here.</span>
          <Link
            to="/app"
            className="font-semibold text-[#B6F184] underline underline-offset-2 hover:text-white"
          >
            Try interactive demo →
          </Link>
        </span>
      </div>

      {/* SECTION B — Navigation */}
      <PublicHeader />

      <main className="flex-1">
        {/* SECTION C — Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-16 pb-20 sm:px-6 sm:pt-24 sm:pb-28">
          <div className="mx-auto max-w-3xl text-center animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E8E3] bg-white px-3.5 py-1 text-xs font-medium text-[#101014] shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-[#B6F184]" />
              Personal Desk · Business Desk · English, Filipino &amp; Taglish
            </span>

            <h1 className="mt-6 text-4xl font-bold tracking-[-0.03em] text-[#101014] sm:text-6xl sm:leading-[1.06]">
              Make Everyday Life and Business Easier.
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#777780] sm:text-lg">
              One intelligent assistant to organize your tasks, understand documents and
              simplify the way you work.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link to="/signup">
                <Button variant="accent" size="lg">
                  Start for Free
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <a href="#how-it-works">
                <Button variant="outline" size="lg">
                  See How It Works
                </Button>
              </a>
            </div>
          </div>

          {/* Real Component Browser-Style Product Window */}
          <div className="mt-14 overflow-hidden rounded-3xl border border-[#1B1B22] bg-[#101014] shadow-2xl">
            {/* Window Chrome */}
            <div className="flex items-center justify-between border-b border-[#1B1B22] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2E2E38]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#2E2E38]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#B6F184]" />
                <span className="ml-3 rounded-full bg-[#1B1B22] px-3 py-1 text-[11px] font-medium text-[#FAFAF7]/70">
                  app.solvia.ai / assistant
                </span>
              </div>
              <span className="rounded-full bg-[#B6F184]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#B6F184]">
                Interactive Product Preview
              </span>
            </div>

            <div className="grid gap-0 lg:grid-cols-12">
              {/* Mock Sidebar inside Window */}
              <div className="hidden border-r border-[#1B1B22] bg-[#101014] p-4 lg:col-span-3 lg:block">
                <div className="rounded-2xl border border-[#2A2A35] bg-[#1B1B22] p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777780]">
                    Active Workspace
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#FAFAF7]">
                    Personal Desk · Isolated
                  </p>
                </div>
                <div className="mt-4 space-y-1 text-xs">
                  {[
                    { label: "Ask SOLVIA AI", active: true },
                    { label: "My Documents (R2)", active: false },
                    { label: "My Tasks & Reminders", active: false },
                    { label: "Business Desk", active: false },
                  ].map((nav) => (
                    <div
                      key={nav.label}
                      className={`rounded-xl px-3 py-2 font-medium ${
                        nav.active
                          ? "bg-[#B6F184] text-[#101014]"
                          : "text-[#FAFAF7]/65"
                      }`}
                    >
                      {nav.label}
                    </div>
                  ))}
                </div>
              </div>

              {/* Mock Chat Canvas */}
              <div className="bg-[#1B1B22] p-5 sm:p-7 lg:col-span-9">
                <div className="space-y-4">
                  <div className="flex justify-end">
                    <div className="max-w-md rounded-2xl bg-[#101014] px-4 py-3 text-sm text-[#FAFAF7]">
                      Can you help me organize yung tasks ko this week and check my uploaded
                      electricity bill?
                    </div>
                  </div>

                  <div className="max-w-xl rounded-2xl border border-[#2A2A35] bg-[#101014]/80 p-4 text-sm text-[#FAFAF7]">
                    <div className="mb-2 flex items-center gap-2 text-[11px] text-[#B6F184]">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>SOLVIA AI · Taglish · Personal Desk</span>
                    </div>
                    <p className="leading-relaxed text-[#FAFAF7]/90">
                      Sure! Let&apos;s organize your week into a clear plan. Here is a
                      suggested checklist you can review before saving:
                    </p>
                    <div className="mt-3 rounded-2xl border border-[#2A2A35] bg-[#1B1B22] p-3.5 text-xs">
                      <p className="font-bold tracking-wider text-[#B6F184]">
                        PROPOSED PLAN (SAMPLE)
                      </p>
                      <ol className="mt-2 space-y-1.5 text-[#FAFAF7]/85">
                        <li>1. Review Meralco bill due date (Jan 5) from My Documents.</li>
                        <li>2. Group weekly market groceries and errands on Saturday.</li>
                        <li>3. Spend 15 minutes Sunday evening reviewing PHP expenses.</li>
                      </ol>
                      <div className="mt-3 flex gap-2">
                        <span className="rounded-full bg-[#B6F184] px-3 py-1 text-[11px] font-semibold text-[#101014]">
                          Review
                        </span>
                        <span className="rounded-full border border-[#343442] px-3 py-1 text-[11px] text-[#FAFAF7]/80">
                          Edit
                        </span>
                        <span className="rounded-full border border-[#343442] px-3 py-1 text-[11px] text-[#777780]">
                          Cancel
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION D — Trust / Capability Strip (Zero Fabricated Metrics) */}
        <section className="border-y border-[#E8E8E3] bg-white py-8">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-center text-xs font-semibold uppercase tracking-widest text-[#777780]">
              Built to simplify personal work and small-business operations
            </p>
            <div className="mt-5 grid gap-3 text-center text-xs font-medium text-[#101014] sm:grid-cols-2 lg:grid-cols-4">
              {[
                "Strictly Isolated Personal & Business Desks",
                "English, Filipino & Natural Taglish AI",
                "Private R2 Document Vault & PDF.js Extraction",
                "Human-in-the-Loop Confirmation Before Saving",
              ].map((cap) => (
                <div
                  key={cap}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#101014]" />
                  <span>{cap}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION E — Product Showcase */}
        <section id="product" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default">Two Focused Desks</Badge>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014] sm:text-4xl">
              One workspace. Many possibilities.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#777780] sm:text-base">
              Keep everyday life and small-business operations neatly separated inside one
              account — zero mixed records, zero clutter.
            </p>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            {/* Personal Desk Card */}
            <div className="rounded-3xl border border-[#E8E8E3] bg-white p-7 sm:p-8">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FAFAF7] text-[#101014] ring-1 ring-[#E8E8E3]">
                  <User className="h-5 w-5" />
                </div>
                <Badge variant="default">Personal Desk</Badge>
              </div>
              <h3 className="mt-5 text-2xl font-bold tracking-tight text-[#101014]">
                Personal Desk
              </h3>
              <p className="mt-2 text-sm text-[#777780]">
                Designed for students, working professionals, freelancers, and households.
              </p>
              <ul className="mt-6 grid gap-2.5 text-sm text-[#101014] sm:grid-cols-2">
                {[
                  "Personal AI assistant",
                  "Tasks & weekly checklists",
                  "Personal expense records",
                  "Private document library",
                  "Bill & schedule reminders",
                  "English, Filipino & Taglish",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#101014]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <Link to="/app/personal" className="mt-7 inline-block">
                <Button variant="outline">
                  Explore Personal Desk
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>

            {/* Business Desk Card */}
            <div className="rounded-3xl border border-[#1B1B22] bg-[#101014] p-7 text-[#FAFAF7] sm:p-8">
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#B6F184] text-[#101014]">
                  <Briefcase className="h-5 w-5" />
                </div>
                <Badge variant="accent">Business Desk</Badge>
              </div>
              <h3 className="mt-5 text-2xl font-bold tracking-tight text-[#FAFAF7]">
                Business Desk
              </h3>
              <p className="mt-2 text-sm text-[#777780]">
                Built for microbusinesses, online sellers, food stalls, and independent
                service providers.
              </p>
              <ul className="mt-6 grid gap-2.5 text-sm text-[#FAFAF7]/90 sm:grid-cols-2">
                {[
                  "AI business assistant",
                  "Sales & expense logs",
                  "Inventory & low-stock alerts",
                  "Supplier & receipt vault",
                  "Daily & weekly summaries",
                  "Multiple business workspaces",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#B6F184]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <Link to="/app/business" className="mt-7 inline-block">
                <Button variant="accent">
                  Explore Business Desk
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* SECTION F — How SOLVIA Works */}
        <section id="how-it-works" className="bg-[#101014] py-20 text-[#FAFAF7]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <Badge variant="accent">How It Works</Badge>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] sm:text-4xl">
                Three calm steps from messy notes to clear action.
              </h2>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {[
                {
                  num: "01",
                  title: "Tell SOLVIA what you need.",
                  desc: "Type naturally in English, Filipino, or Taglish — or upload a PDF, receipt, bill, or invoice.",
                },
                {
                  num: "02",
                  title: "Let AI organize your information.",
                  desc: "SOLVIA structures checklists, extracts document fields, and highlights key dates and totals.",
                },
                {
                  num: "03",
                  title: "Review, approve and take action.",
                  desc: "Verify every detail side-by-side and confirm before anything is saved to your workspace.",
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="rounded-3xl border border-[#24242E] bg-[#1B1B22] p-7 transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <span className="text-4xl font-bold tracking-tight text-[#B6F184]">
                    {step.num}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold text-[#FAFAF7]">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#777780]">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION G — Feature Showcase (6 Alternating Blocks) */}
        <section id="features" className="mx-auto max-w-6xl space-y-16 px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default">Core Capabilities</Badge>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014] sm:text-4xl">
              Everything you need, thoughtfully connected.
            </h2>
          </div>

          {[
            {
              tag: "01 · AI Assistant",
              icon: MessageSquare,
              title: "Conversational help that remembers your workspace context",
              desc: "Stream real-time answers, maintain multiple D1-saved conversations, regenerate responses, and review structured plans without mixing personal and business data.",
              preview: (
                <div className="space-y-2.5 text-xs">
                  <div className="rounded-2xl bg-[#101014] px-4 py-3 text-[#FAFAF7]">
                    &ldquo;Help me write a polite restock message for regular coffee customers.&rdquo;
                  </div>
                  <div className="rounded-2xl border border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3 text-[#101014]">
                    <span className="font-semibold">SOLVIA AI:</span> Drafted a warm Taglish
                    announcement with pickup hours and menu highlights ready to copy.
                  </div>
                </div>
              ),
            },
            {
              tag: "02 · AI Document Intelligence",
              icon: FileText,
              title: "Upload receipts, bills, and invoices — review fields side-by-side",
              desc: "PDF.js extracts selectable text first, private Cloudflare R2 protects every file, and split-screen review lets you inspect confidence badges, edit fields, and explain documents in plain language.",
              preview: (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-[#E8E8E3] bg-[#FAFAF7] px-3.5 py-2.5">
                    <span className="font-semibold">Meralco_Bill_Dec2026.pdf</span>
                    <Badge variant="accent">Ready for Review</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-[#FAFAF7] p-3">
                      <p className="text-[10px] text-[#777780]">Due Date</p>
                      <p className="mt-0.5 font-semibold">Jan 05, 2027</p>
                    </div>
                    <div className="rounded-xl bg-[#FAFAF7] p-3">
                      <p className="text-[10px] text-[#777780]">Amount Due (Sample)</p>
                      <p className="mt-0.5 font-semibold">₱2,480.50</p>
                    </div>
                  </div>
                </div>
              ),
            },
            {
              tag: "03 · Personal Life Management",
              icon: User,
              title: "Stay ahead of bills, errands, and personal expenses",
              desc: "Manage prioritized tasks, Asia/Manila bill reminders, and categorized PHP expenses in one calm Personal Desk.",
              preview: (
                <div className="space-y-2 text-xs">
                  {[
                    { t: "Pay Meralco electricity bill", badge: "High" },
                    { t: "Prepare weekly market grocery list", badge: "In Progress" },
                    { t: "Renew home fiber internet", badge: "Reminder" },
                  ].map((item) => (
                    <div
                      key={item.t}
                      className="flex items-center justify-between rounded-xl bg-[#FAFAF7] px-3.5 py-2.5"
                    >
                      <span className="font-medium text-[#101014]">{item.t}</span>
                      <Badge variant="default">{item.badge}</Badge>
                    </div>
                  ))}
                </div>
              ),
            },
            {
              tag: "04 · Business Management",
              icon: BarChart3,
              title: "Clear daily sales, expenses, and low-stock visibility",
              desc: "Log sales and operating expenses quickly, spot low-stock items before you run out, and view honest daily & weekly summaries (clearly distinguished from official tax filings).",
              preview: (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-[#FAFAF7] p-3">
                    <p className="text-[10px] text-[#777780]">Recorded Sales</p>
                    <p className="mt-1 font-bold text-[#101014]">₱2,790</p>
                  </div>
                  <div className="rounded-xl bg-[#FAFAF7] p-3">
                    <p className="text-[10px] text-[#777780]">Expenses</p>
                    <p className="mt-1 font-bold text-[#101014]">₱1,200</p>
                  </div>
                  <div className="rounded-xl bg-[#B6F184]/35 p-3">
                    <p className="text-[10px] text-[#101014]">Low Stock</p>
                    <p className="mt-1 font-bold text-[#101014]">2 items</p>
                  </div>
                </div>
              ),
            },
            {
              tag: "05 · Multilingual AI",
              icon: Globe,
              title: "Natural English, Filipino, and Taglish support",
              desc: "Write the way you actually speak. SOLVIA automatically detects English, Filipino, or Taglish — or follows your chosen response language.",
              preview: (
                <div className="space-y-2 text-xs">
                  <div className="rounded-xl bg-[#FAFAF7] p-3">
                    <span className="font-semibold">Filipino:</span> &ldquo;Paano ko aayusin ang
                    mga gawain ko ngayong linggo?&rdquo;
                  </div>
                  <div className="rounded-xl bg-[#FAFAF7] p-3">
                    <span className="font-semibold">Taglish:</span> &ldquo;Help me organize yung
                    business expenses ko this week.&rdquo;
                  </div>
                </div>
              ),
            },
            {
              tag: "06 · Secure Workspaces",
              icon: Lock,
              title: "Server-enforced isolation across every desk",
              desc: "Every API call verifies your Better Auth session and Cloudflare D1 workspace membership. Personal data and Business data never cross boundaries.",
              preview: (
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#101014] px-3.5 py-2 font-medium text-[#FAFAF7]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#B6F184]" />
                    Better Auth + D1
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-[#FAFAF7] px-3.5 py-2 font-medium text-[#101014]">
                    Private Cloudflare R2
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E8E3] bg-[#FAFAF7] px-3.5 py-2 font-medium text-[#101014]">
                    Turnstile Protected
                  </span>
                </div>
              ),
            },
          ].map((feat, idx) => (
            <div
              key={feat.tag}
              className="grid items-center gap-8 rounded-3xl border border-[#E8E8E3] bg-white p-7 sm:p-10 lg:grid-cols-12"
            >
              <div className={`space-y-3 lg:col-span-6 ${idx % 2 === 1 ? "lg:order-2" : ""}`}>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#777780]">
                  <feat.icon className="h-4 w-4 text-[#101014]" />
                  {feat.tag}
                </span>
                <h3 className="text-2xl font-bold tracking-tight text-[#101014]">
                  {feat.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#777780]">{feat.desc}</p>
              </div>
              <div className={`lg:col-span-6 ${idx % 2 === 1 ? "lg:order-1" : ""}`}>
                <div className="rounded-2xl border border-[#E8E8E3] bg-white p-5 shadow-xs">
                  {feat.preview}
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* SECTION H — Interactive Product Demonstration */}
        <section className="border-y border-[#E8E8E3] bg-white py-20">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="text-center">
              <Badge variant="accent">Interactive Demo Preview</Badge>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014]">
                Switch views to see SOLVIA in action
              </h2>
              <p className="mt-2 text-sm text-[#777780]">
                Sample demonstration data shown below — click Launch to test the live app.
              </p>

              <div className="mt-6 inline-flex flex-wrap justify-center gap-1.5 rounded-full border border-[#E8E8E3] bg-[#FAFAF7] p-1.5">
                {[
                  { id: "personal" as const, label: "Personal Desk" },
                  { id: "business" as const, label: "Business Desk" },
                  { id: "documents" as const, label: "Document Intelligence" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveDemoTab(tab.id)}
                    className={`rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      activeDemoTab === tab.id
                        ? "bg-[#101014] text-[#B6F184] shadow-xs"
                        : "text-[#777780] hover:text-[#101014]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8 rounded-3xl border border-[#E8E8E3] bg-[#FAFAF7] p-6 sm:p-8">
              {activeDemoTab === "personal" && (
                <div className="grid gap-6 md:grid-cols-2">
                  <div className="space-y-3">
                    <Badge variant="default">Sample Demonstration Data</Badge>
                    <h3 className="text-xl font-bold text-[#101014]">Personal Overview</h3>
                    <p className="text-sm text-[#777780]">
                      Track bills, weekly tasks, and personal PHP expenses separately from
                      work.
                    </p>
                    <Link to="/app/personal" className="inline-block pt-1">
                      <Button size="sm">Open Personal Desk →</Button>
                    </Link>
                  </div>
                  <div className="space-y-2.5 rounded-2xl border border-[#E8E8E3] bg-white p-4 text-xs">
                    <div className="flex justify-between">
                      <span className="font-semibold">Pay Meralco bill</span>
                      <Badge variant="danger">High Priority</Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-semibold">Weekly groceries</span>
                      <span className="font-bold">₱1,450.00</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-semibold">Home fiber internet</span>
                      <span className="font-bold">₱1,699.00</span>
                    </div>
                  </div>
                </div>
              )}

              {activeDemoTab === "business" && (
                <div className="grid gap-6 md:grid-cols-2">
                  <div className="space-y-3">
                    <Badge variant="default">Sample Demonstration Data</Badge>
                    <h3 className="text-xl font-bold text-[#101014]">
                      Kapehan ni Maria (Business Desk)
                    </h3>
                    <p className="text-sm text-[#777780]">
                      Record sales, track ingredients and packaging, and spot low-stock
                      items early.
                    </p>
                    <Link to="/app/business" className="inline-block pt-1">
                      <Button size="sm">Open Business Desk →</Button>
                    </Link>
                  </div>
                  <div className="space-y-2.5 rounded-2xl border border-[#E8E8E3] bg-white p-4 text-xs">
                    <div className="flex justify-between">
                      <span>Recorded Sales (Sample)</span>
                      <span className="font-bold text-[#101014]">₱2,790.00</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Recorded Expenses (Sample)</span>
                      <span className="font-bold text-[#777780]">₱1,200.00</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[#E8E8E3] pt-2">
                      <span>Arabica Espresso Beans</span>
                      <Badge variant="warning">3 left (Low Stock)</Badge>
                    </div>
                  </div>
                </div>
              )}

              {activeDemoTab === "documents" && (
                <div className="grid gap-6 md:grid-cols-2">
                  <div className="space-y-3">
                    <Badge variant="default">Sample Demonstration Data</Badge>
                    <h3 className="text-xl font-bold text-[#101014]">
                      AI Document Intelligence
                    </h3>
                    <p className="text-sm text-[#777780]">
                      Upload PDFs or receipt photos, verify extracted totals, and get
                      Taglish or Filipino explanations.
                    </p>
                    <Link to="/app/documents" className="inline-block pt-1">
                      <Button size="sm">Open My Documents →</Button>
                    </Link>
                  </div>
                  <div className="space-y-2.5 rounded-2xl border border-[#E8E8E3] bg-white p-4 text-xs">
                    <div className="flex justify-between">
                      <span className="font-semibold">Supplier_Invoice_1042.pdf</span>
                      <Badge variant="accent">Private R2</Badge>
                    </div>
                    <p className="text-[#777780]">
                      Subtotal ₱2,500 + Tax ₱300 = <strong>₱2,800.00</strong> (Arithmetic
                      verified)
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION I — Product-Use Examples (Honest — No Fabricated Testimonials) */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default">Everyday Use Cases</Badge>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014]">
              Designed for real Philippine workflows
            </h2>
            <p className="mt-2 text-sm text-[#777780]">
              Illustrative product-use examples (verified customer stories will be published
              as real users onboard).
            </p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {[
              {
                role: "Small Cafe & Food Seller",
                example:
                  "Logs daily drink sales and ingredient runs in Business Desk while keeping home utility bills strictly inside Personal Desk.",
              },
              {
                role: "Freelancer & Online Seller",
                example:
                  "Uploads supplier PDFs and courier receipts to My Documents, edits extracted totals, and drafts polite customer updates in Taglish.",
              },
              {
                role: "Working Professional & Household",
                example:
                  "Uses Ask SOLVIA to turn messy weekly errands and monthly bills into a calm checklist with clear due-date reminders.",
              },
            ].map((story) => (
              <div
                key={story.role}
                className="rounded-3xl border border-[#E8E8E3] bg-white p-6"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#777780]">
                  Example Use Case
                </span>
                <h3 className="mt-2 text-base font-bold text-[#101014]">{story.role}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#777780]">{story.example}</p>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION J — Comparison (Manual vs. SOLVIA) */}
        <section className="border-y border-[#E8E8E3] bg-white py-20">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="text-center">
              <Badge variant="default">Why Switch</Badge>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014]">
                Manual organization vs. SOLVIA AI
              </h2>
            </div>

            <div className="mt-10 overflow-hidden rounded-3xl border border-[#E8E8E3]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead className="border-b border-[#E8E8E3] bg-[#FAFAF7] text-xs uppercase text-[#777780]">
                    <tr>
                      <th className="px-6 py-4">Workflow</th>
                      <th className="px-6 py-4">Manual Way</th>
                      <th className="px-6 py-4 text-[#101014]">With SOLVIA AI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E3] bg-white">
                    {COMPARISON_ROWS.map((row) => (
                      <tr key={row.area}>
                        <td className="px-6 py-4 font-semibold text-[#101014]">{row.area}</td>
                        <td className="px-6 py-4 text-[#777780]">
                          <span className="inline-flex items-start gap-2">
                            <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                            <span>{row.manual}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4 font-medium text-[#101014]">
                          <span className="inline-flex items-start gap-2">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            <span>{row.solvia}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION K — Pricing */}
        <section id="pricing" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default">Proposed Early-Access Pricing · No Live Billing Yet</Badge>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014] sm:text-4xl">
              Simple Philippine Peso plans
            </h2>
            <p className="mt-2 text-sm text-[#777780]">
              Start free. Proposed paid plans are preview-only until customer validation and
              merchant onboarding are finalized.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {Object.values(PLAN_DEFINITIONS).map((plan) => {
              const highlighted = plan.id === "business_solo";
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-3xl border p-7 ${
                    highlighted
                      ? "border-[#101014] bg-[#101014] text-[#FAFAF7] shadow-xl"
                      : "border-[#E8E8E3] bg-white text-[#101014]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-bold">{plan.name}</h3>
                      <Badge variant={highlighted ? "accent" : "default"}>
                        {highlighted ? "Recommended" : plan.badge}
                      </Badge>
                    </div>
                    <p
                      className={`mt-4 text-3xl font-bold tracking-tight ${
                        highlighted ? "text-[#B6F184]" : "text-[#101014]"
                      }`}
                    >
                      {plan.monthlyPricePhp === 0
                        ? "₱0"
                        : `₱${plan.monthlyPricePhp}`}
                      <span
                        className={`text-sm font-normal ${
                          highlighted ? "text-[#777780]" : "text-[#777780]"
                        }`}
                      >
                        /month
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-[#777780]">
                      {plan.monthlyPricePhp === 0
                        ? "Free starter tier"
                        : "Proposed early-access pricing"}
                    </p>
                    <p className="mt-3 text-sm leading-relaxed text-[#777780]">
                      {plan.description}
                    </p>
                    <ul className="mt-6 space-y-2.5 text-sm">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <Check
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              highlighted ? "text-[#B6F184]" : "text-[#101014]"
                            }`}
                          />
                          <span className={highlighted ? "text-[#FAFAF7]/90" : "text-[#101014]"}>
                            {feat}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link to="/signup" className="mt-8 block">
                    <Button
                      variant={highlighted ? "accent" : "outline"}
                      size="lg"
                      className="w-full"
                    >
                      {plan.id === "free" ? "Start for Free" : "Preview Plan in Demo"}
                    </Button>
                  </Link>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION L — FAQ Accordion */}
        <section id="faq" className="border-t border-[#E8E8E3] bg-white py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <div className="text-center">
              <Badge variant="default">FAQ</Badge>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-[#101014]">
                Frequently asked questions
              </h2>
            </div>

            <div className="mt-10 divide-y divide-[#E8E8E3] rounded-3xl border border-[#E8E8E3] bg-[#FAFAF7]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left text-sm font-semibold text-[#101014] hover:text-[#101014] cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#777780] transition-transform duration-200 ${
                          isOpen ? "rotate-180 text-[#101014]" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm leading-relaxed text-[#777780]">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION M — Final CTA */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="rounded-3xl bg-[#101014] px-6 py-16 text-center text-[#FAFAF7] sm:px-12">
            <Package className="mx-auto h-8 w-8 text-[#B6F184]" />
            <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
              Less busywork. More time for what matters.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-sm text-[#777780] sm:text-base">
              Start organizing your life and business with SOLVIA AI.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link to="/signup">
                <Button variant="accent" size="lg">
                  Get Started Free
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to="/app">
                <Button
                  variant="outline"
                  size="lg"
                  className="border-[#2E2E38] bg-[#1B1B22] text-[#FAFAF7] hover:bg-[#252530]"
                >
                  Explore SOLVIA
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION N — Footer */}
      <PublicFooter />
    </div>
  );
}
