import type { Env } from "../../../worker-configuration";

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  actionUrl?: string;
  kind: "email_verification" | "password_reset";
}

export interface EmailDeliveryResult {
  delivered: boolean;
  adapter: "development_console" | "transactional_api" | "unconfigured";
  reason?: string;
}

export interface DevEmailLogEntry extends OutboundEmail {
  sentAt: string;
}

// Used ONLY in development / automated tests to verify verification & reset links
// without ever exposing tokens in production HTTP responses.
const devEmailInbox: DevEmailLogEntry[] = [];

export function getDevEmailInboxForTests(): DevEmailLogEntry[] {
  return [...devEmailInbox];
}

export function clearDevEmailInbox(): void {
  devEmailInbox.length = 0;
}

export async function sendTransactionalEmail(
  env: Env,
  email: OutboundEmail
): Promise<EmailDeliveryResult> {
  if (env.APP_ENV === "development") {
    devEmailInbox.unshift({
      ...email,
      sentAt: new Date().toISOString(),
    });
    if (devEmailInbox.length > 30) devEmailInbox.pop();

    // Log development verification/reset links ONLY to local console
    console.info(
      `[SOLVIA DEV EMAIL] (${email.kind}) To: ${email.to} | Subject: ${email.subject}` +
        (email.actionUrl ? ` | Link: ${email.actionUrl}` : "")
    );
    return { delivered: true, adapter: "development_console" };
  }

  // Production / Staging: require a configured transactional email provider (e.g., Resend)
  if (!env.EMAIL_PROVIDER_API_KEY || !env.EMAIL_FROM) {
    console.warn(
      `[SOLVIA EMAIL] Transactional email provider is not configured in ${env.APP_ENV}. Email to ${email.to} was not sent.`
    );
    return {
      delivered: false,
      adapter: "unconfigured",
      reason: "Transactional email provider credentials are not configured.",
    };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.EMAIL_PROVIDER_API_KEY}`,
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email.to],
      subject: email.subject,
      text: email.text,
    }),
  });

  if (!res.ok) {
    return {
      delivered: false,
      adapter: "transactional_api",
      reason: `Email provider returned HTTP ${res.status}`,
    };
  }

  return { delivered: true, adapter: "transactional_api" };
}
