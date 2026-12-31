import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Mail, RefreshCw } from "lucide-react";
import { BrandLogo, DemoModeBanner } from "@/components/common/brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const email = params.get("email") || "";
  const initialStatus = params.get("status");

  const [state, setState] = useState<"pending" | "verifying" | "success" | "expired">(
    token
      ? "verifying"
      : initialStatus === "success"
      ? "success"
      : initialStatus === "expired"
      ? "expired"
      : "pending"
  );
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
      credentials: "include",
    })
      .then((res) => {
        if (!active) return;
        setState(res.ok ? "success" : "expired");
      })
      .catch(() => {
        if (active) setState("expired");
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleResend() {
    if (!email || resending) return;
    setResending(true);
    setResendMessage(null);
    try {
      const res = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          callbackURL: `${window.location.origin}/verify-email?status=success`,
        }),
      });
      if (res.status === 429) {
        setResendMessage("Too many requests. Please wait a minute before trying again.");
      } else if (res.ok) {
        setResendMessage(
          "A new verification email was queued (check your local dev console in Development Mode)."
        );
      } else {
        setResendMessage("Unable to resend verification email right now.");
      }
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <DemoModeBanner compact />
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
        <Link to="/" className="mb-6">
          <BrandLogo />
        </Link>

        <Card className="w-full max-w-md shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">
              {state === "success"
                ? "Email Verified"
                : state === "expired"
                ? "Verification Link Expired"
                : state === "verifying"
                ? "Verifying Your Email..."
                : "Verify Your Email Address"}
            </CardTitle>
            <CardDescription>
              {state === "success"
                ? "Your email has been confirmed. You are ready to set up your SOLVIA workspace."
                : state === "expired"
                ? "This verification link is invalid or has expired."
                : "Check your inbox (or local dev server console) for your verification link."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {state === "success" && (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <p>Email verification succeeded. Continue to personalized onboarding.</p>
                </div>
                <Link to="/onboarding" className="block">
                  <Button className="w-full">Continue to Onboarding</Button>
                </Link>
              </div>
            )}

            {state === "expired" && (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <p>
                    Your verification token could not be validated or has expired. Request
                    a new verification link below.
                  </p>
                </div>
                {email && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={handleResend}
                    disabled={resending}
                  >
                    <RefreshCw className="h-4 w-4" />
                    {resending ? "Sending..." : "Resend Verification Email"}
                  </Button>
                )}
                <Link to="/login" className="block">
                  <Button variant="ghost" className="w-full">
                    Return to Sign In
                  </Button>
                </Link>
              </div>
            )}

            {(state === "pending" || state === "verifying") && (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-700">
                  <Mail className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <p>
                    We sent a verification link{email ? ` to ${email}` : ""}. In local
                    development, verification links are logged only to the Worker console.
                  </p>
                </div>

                {resendMessage && (
                  <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                    {resendMessage}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  {email && (
                    <Button
                      variant="outline"
                      onClick={handleResend}
                      disabled={resending}
                      className="w-full"
                    >
                      <RefreshCw className="h-4 w-4" />
                      {resending ? "Resending..." : "Resend Verification Email"}
                    </Button>
                  )}
                  <Link to="/onboarding" className="block">
                    <Button className="w-full">Continue to Onboarding</Button>
                  </Link>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
