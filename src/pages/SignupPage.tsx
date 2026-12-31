import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, ShieldCheck, UserPlus } from "lucide-react";
import { BrandLogo, DemoModeBanner } from "@/components/common/brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { signupSchema } from "@/lib/validation/schemas";
import { useWorkspace } from "@/features/workspaces/workspace-context";

export default function SignupPage() {
  const navigate = useNavigate();
  const { signInDemo } = useWorkspace();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    if (!acceptTerms || !acceptPrivacy) {
      setError("Please agree to the Terms of Service and acknowledge the Privacy Policy.");
      return;
    }

    const parsed = signupSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      acceptTerms,
      acceptPrivacy,
    });
    if (!parsed.success) {
      const firstErr = Object.values(parsed.error.flatten().fieldErrors).flat()[0];
      setError(firstErr || "Please check all required registration fields.");
      return;
    }

    setLoading(true);
    try {
      // 1. Server-side Cloudflare Turnstile verification
      const tsRes = await fetch("/api/auth/verify-turnstile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "dev-turnstile-token" }),
      });
      if (!tsRes.ok) {
        setError("Security verification failed. Please refresh and try again.");
        return;
      }

      // 2. Real Better Auth registration on Cloudflare D1
      const authRes = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: parsed.data.fullName,
          email: parsed.data.email,
          password: parsed.data.password,
        }),
      });

      const authData = (await authRes.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
        user?: { email?: string; name?: string };
      };

      if (!authRes.ok) {
        setError(
          authData.message ||
            authData.error?.message ||
            "Could not create your account. Please verify your details and try again."
        );
        return;
      }

      // Confirmed by backend — sync client state & proceed to email verification screen
      signInDemo(
        authData.user?.email || parsed.data.email,
        authData.user?.name || parsed.data.fullName
      );
      navigate(`/verify-email?email=${encodeURIComponent(parsed.data.email)}`);
    } catch {
      setError("Network error while creating your account. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7]">
      <DemoModeBanner compact />
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <Link to="/" className="mb-6">
          <BrandLogo />
        </Link>

        <Card className="w-full max-w-md shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">Create your SOLVIA account</CardTitle>
            <CardDescription>
              Secured by Better Auth on Cloudflare D1 and Turnstile.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="signup-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Full name
                </label>
                <Input
                  id="signup-name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Maria Santos"
                  disabled={loading}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="signup-email"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Email address
                </label>
                <Input
                  id="signup-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maria@example.com"
                  disabled={loading}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Password (min. 8 characters, letters &amp; numbers)
                </label>
                <div className="relative">
                  <Input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pr-10"
                    disabled={loading}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-confirm-password"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Confirm password
                </label>
                <div className="relative">
                  <Input
                    id="signup-confirm-password"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pr-10"
                    disabled={loading}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs text-slate-700">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0f294a]"
                  />
                  <span>
                    I agree to the SOLVIA AI{" "}
                    <Link to="/terms" className="font-semibold text-[#0f294a] underline">
                      Terms of Service
                    </Link>
                    .
                  </span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptPrivacy}
                    onChange={(e) => setAcceptPrivacy(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0f294a]"
                  />
                  <span>
                    I acknowledge the{" "}
                    <Link to="/privacy" className="font-semibold text-[#0f294a] underline">
                      Privacy Policy
                    </Link>{" "}
                    and understand SOLVIA is an organization assistant.
                  </span>
                </label>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Cloudflare Turnstile protection active (Dev Test Mode)</span>
              </div>

              {error && (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                <UserPlus className="h-4 w-4" />
                {loading ? "Creating account..." : "Create Account"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <p className="mt-5 text-center text-xs text-slate-500">
              Already have an account?{" "}
              <Link to="/login" className="font-semibold text-[#0f294a] hover:underline">
                Sign In
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
