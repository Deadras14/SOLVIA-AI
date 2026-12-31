import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Briefcase, Plus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useWorkspace } from "@/features/workspaces/workspace-context";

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

export default function WorkspaceCreatePage() {
  const navigate = useNavigate();
  const { addWorkspace, switchWorkspace } = useWorkspace();

  const [name, setName] = useState("");
  const [businessCategory, setBusinessCategory] = useState<string>("Online selling");
  const [countryCode, setCountryCode] = useState("PH");
  const [currency, setCurrency] = useState("PHP");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError("Business name must be at least 2 characters.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          type: "business",
          businessCategory,
          countryCode,
          currency,
          description: description.trim() || undefined,
          preferredLanguage: "en",
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        workspace?: { id: string; name: string };
        error?: string;
      };

      if (!res.ok || !body.workspace) {
        setError(body.error || "Could not create business workspace.");
        return;
      }

      const localWs = addWorkspace({
        name: body.workspace.name,
        type: "business",
        businessType: businessCategory,
        currency,
        preferredLanguage: "en",
      });
      switchWorkspace(localWs.id);
      navigate("/app/workspaces");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/app/workspaces"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0f294a]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Workspaces
      </Link>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Briefcase className="h-5 w-5 text-[#0f294a]" />
            Create Business Workspace
          </CardTitle>
          <CardDescription>
            Each business workspace has its own isolated sales, expenses, inventory,
            documents, and AI assistant context.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Business name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., My Online Store"
                disabled={loading}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Business category
              </label>
              <Select
                value={businessCategory}
                onChange={(e) => setBusinessCategory(e.target.value)}
                disabled={loading}
              >
                {BUSINESS_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Country
                </label>
                <Select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  disabled={loading}
                >
                  <option value="PH">Philippines (PH)</option>
                  <option value="SG">Singapore (SG)</option>
                  <option value="US">United States (US)</option>
                  <option value="GB">United Kingdom (GB)</option>
                  <option value="AU">Australia (AU)</option>
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Currency
                </label>
                <Select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  disabled={loading}
                >
                  <option value="PHP">PHP (₱)</option>
                  <option value="USD">USD ($)</option>
                  <option value="SGD">SGD (S$)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="AUD">AUD (A$)</option>
                </Select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Description (optional)
              </label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of products or services"
                disabled={loading}
              />
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Link to="/app/workspaces">
                <Button variant="outline" type="button">
                  Cancel
                </Button>
              </Link>
              <Button type="submit" disabled={loading}>
                <Plus className="h-4 w-4" />
                {loading ? "Creating..." : "Create Workspace"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
