import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import { profiles, schema, userPreferences } from "../../../worker/db/schema";
import { sendTransactionalEmail } from "../email/email-service";

export function createBetterAuth(env: Env) {
  const db = drizzle(env.DB, { schema });

  const secret =
    env.BETTER_AUTH_SECRET ||
    (env.APP_ENV === "development"
      ? "solvia-local-dev-secret-change-in-production-32chars"
      : undefined);

  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is required in staging/production. Set it using `wrangler secret put BETTER_AUTH_SECRET`."
    );
  }

  const baseURL = env.APP_URL || "http://localhost:5173";
  const trustedOrigins = [
    baseURL,
    ...(env.TRUSTED_ORIGINS
      ? env.TRUSTED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
      : []),
    ...(env.APP_ENV === "development"
      ? ["http://localhost:5173", "http://127.0.0.1:5173"]
      : []),
  ];

  return betterAuth({
    appName: env.APP_NAME || "SOLVIA AI",
    secret,
    baseURL,
    basePath: "/api/auth",
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: false,
      async sendResetPassword({ user: targetUser, url, token }) {
        const appResetUrl = `${baseURL}/reset-password?token=${encodeURIComponent(token)}`;
        await sendTransactionalEmail(env, {
          to: targetUser.email,
          subject: "Reset your SOLVIA AI password",
          kind: "password_reset",
          actionUrl: appResetUrl,
          text: `We received a request to reset your SOLVIA AI password. Open this link to set a new password: ${appResetUrl}\n\n(Better Auth reference: ${url})`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60, // 1 hour
      async sendVerificationEmail({ user: targetUser, url, token }) {
        const appVerifyUrl = `${baseURL}/verify-email?token=${encodeURIComponent(token)}`;
        await sendTransactionalEmail(env, {
          to: targetUser.email,
          subject: "Verify your SOLVIA AI email address",
          kind: "email_verification",
          actionUrl: appVerifyUrl,
          text: `Welcome to SOLVIA AI! Please verify your email address by opening: ${appVerifyUrl}\n\n(Better Auth reference: ${url})`,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily
      cookieCache: {
        enabled: false,
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 15 },
        "/sign-up/email": { window: 60, max: 10 },
        "/send-verification-email": { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: env.APP_ENV === "production",
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (createdUser) => {
            const nowIso = new Date().toISOString();
            await db
              .insert(profiles)
              .values({
                id: createdUser.id,
                userId: createdUser.id,
                email: createdUser.email,
                fullName: createdUser.name,
                displayName: createdUser.name,
                preferredLanguage: "en",
                language: "en",
                country: "Philippines",
                countryCode: "PH",
                timezone: env.DEFAULT_TIMEZONE || "Asia/Manila",
                currency: env.DEFAULT_CURRENCY || "PHP",
                onboardingCompleted: false,
                onboardingStep: 1,
                createdAt: nowIso,
                updatedAt: nowIso,
              })
              .onConflictDoNothing();

            await db
              .insert(userPreferences)
              .values({
                id: crypto.randomUUID(),
                userId: createdUser.id,
                language: "en",
                currency: env.DEFAULT_CURRENCY || "PHP",
                theme: "system",
                timezone: env.DEFAULT_TIMEZONE || "Asia/Manila",
                createdAt: nowIso,
                updatedAt: nowIso,
              })
              .onConflictDoNothing();
          },
        },
      },
    },
  });
}
