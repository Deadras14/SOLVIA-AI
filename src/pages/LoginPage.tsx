import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, FlaskConical, Lock, ShieldCheck } from "lucide-react";
import { BrandLogo, DemoModeBanner } from "@/components/common/brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { loginSchema } from "@/lib/validation/schemas";
import { useWorkspace } from "@/features/workspaces/workspace-context";

export default function LoginPage() {
  const navigate = useNavigate();
  const { signInDemo } = useWorkspace();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError("Invalid email or password.");
      return;
    }

    setLoading(true);
    try {
      const tsRes = await fetch("/api/auth/verify-turnstile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "dev-turnstile-token" }),
      });
      if (!tsRes.ok) {
        setError("Security verification failed. Please try again.");
        return;
      }

      const authRes = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: parsed.data.email,
          password: parsed.data.password,
          rememberMe,
        }),
      });

      if (!authRes.ok) {
        // Generic error message — never discloses whether an email exists
        setError("Invalid email or password.");
        return;
      }

      const data = (await authRes.json().catch(() => ({}))) as {
        user?: { name?: string; email?: string };
      };
      signInDemo(data.user?.email || parsed.data.email, data.user?.name);

      // Check onboarding status to route to the right destination
      const onbRes = await fetch("/api/onboarding", { credentials: "include" }).catch(
        () => null
      );
      if (onbRes && onbRes.ok) {
        const onbData = (await onbRes.json()) as { onboarding?: { completed?: boolean } };
        if (onbData.onboarding && !onbData.onboarding.completed) {
          navigate("/onboarding");
          return;
        }
      }

      navigate("/app");
    } catch {
      setError("Unable to sign in right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function enterDemoMode() {
    signInDemo("maria.santos@demo.solvia.ai", "Maria Santos (Demo User)");
    navigate("/app");
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7]">
      <DemoModeBanner compact />
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
        <Link to="/" className="mb-6">
          <BrandLogo />
        </Link>

        <Card className="w-full max-w-md shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">Sign in to SOLVIA AI</CardTitle>
            <CardDescription>
              Better Auth + Cloudflare D1 secure cookie sessions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Email address
                </label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  disabled={loading}
                  required
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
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

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0f294a]"
                />
                <span>Remember me on this device</span>
              </label>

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
                <Lock className="h-4 w-4" />
                {loading ? "Signing in..." : "Sign In"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-[11px] uppercase">
                <span className="bg-white px-2 text-slate-400">Local Development</span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={enterDemoMode}
            >
              <FlaskConical className="h-4 w-4 text-amber-700" />
              Continue in Local Demo Mode
            </Button>

            <p className="text-center text-xs text-slate-500">
              Don&apos;t have an account?{" "}
              <Link to="/signup" className="font-semibold text-[#0f294a] hover:underline">
                Get Started Free
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
