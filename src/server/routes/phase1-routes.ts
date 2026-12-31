import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../../../worker-configuration";
import { profiles, schema, userPreferences } from "../../../worker/db/schema";
import {
  requireAuthMiddleware,
  type AuthVariables,
} from "../middleware/auth-middleware";
import {
  archiveWorkspace,
  createBusinessWorkspace,
  ensurePersonalWorkspace,
  ensureUserProfileAndPreferences,
  getActiveWorkspace,
  getWorkspaceDetails,
  listUserWorkspaces,
  restoreWorkspace,
  setActiveWorkspace,
  updateWorkspaceDetails,
} from "../workspaces/workspace-service";
import { recordWorkspaceAudit } from "../audit/audit-service";
import {
  activeWorkspaceUpdateSchema,
  onboardingUpdateSchema,
  preferencesUpdateSchema,
  profileUpdateSchema,
  workspaceCreateSchema,
  workspaceUpdateSchema,
} from "../../lib/validation/schemas";
import { sanitizeFileName } from "../../lib/security/sanitize";

export const phase1Routes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

// Every Phase 1 profile, preferences, onboarding, and workspace route requires authentication
phase1Routes.use("*", requireAuthMiddleware);

// =============================================================================
// 1. User Profile (GET /api/profile, PATCH /api/profile, R2 Avatar)
// =============================================================================
phase1Routes.get("/profile", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const rows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);

  const profile = rows[0];
  return c.json({
    profile: {
      id: profile.id,
      userId: profile.userId || profile.id,
      email: profile.email,
      fullName: profile.fullName,
      displayName: profile.displayName || profile.fullName,
      avatarUrl: profile.avatarKey ? "/api/profile/avatar" : null,
      country: profile.country,
      countryCode: profile.countryCode || "PH",
      language: profile.language || profile.preferredLanguage || "en",
      currency: profile.currency || "PHP",
      timezone: profile.timezone || "Asia/Manila",
      onboardingCompleted: Boolean(profile.onboardingCompleted),
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    },
  });
});

phase1Routes.patch("/profile", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const body = await c.req.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid profile data.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  // Never trust user_id from body — always update authUser.id
  const nowIso = new Date().toISOString();
  await db
    .update(profiles)
    .set({
      ...(parsed.data.fullName !== undefined ? { fullName: parsed.data.fullName } : {}),
      ...(parsed.data.displayName !== undefined
        ? { displayName: parsed.data.displayName }
        : {}),
      ...(parsed.data.country !== undefined ? { country: parsed.data.country } : {}),
      ...(parsed.data.countryCode !== undefined
        ? { countryCode: parsed.data.countryCode.toUpperCase() }
        : {}),
      ...(parsed.data.language !== undefined
        ? {
            language: parsed.data.language,
            preferredLanguage: parsed.data.language,
          }
        : {}),
      ...(parsed.data.currency !== undefined ? { currency: parsed.data.currency } : {}),
      ...(parsed.data.timezone !== undefined ? { timezone: parsed.data.timezone } : {}),
      updatedAt: nowIso,
    })
    .where(eq(profiles.id, authUser.id));

  // Keep user_preferences synced for language/currency/timezone
  if (parsed.data.language || parsed.data.currency || parsed.data.timezone) {
    await db
      .update(userPreferences)
      .set({
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
        ...(parsed.data.currency ? { currency: parsed.data.currency } : {}),
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
        updatedAt: nowIso,
      })
      .where(eq(userPreferences.userId, authUser.id));
  }

  await recordWorkspaceAudit(db, {
    actorUserId: authUser.id,
    action: "profile.updated",
    resourceType: "profile",
    resourceId: authUser.id,
  });

  const updated = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);

  return c.json({
    profile: {
      id: updated[0].id,
      userId: updated[0].userId || updated[0].id,
      email: updated[0].email,
      fullName: updated[0].fullName,
      displayName: updated[0].displayName || updated[0].fullName,
      avatarUrl: updated[0].avatarKey ? "/api/profile/avatar" : null,
      country: updated[0].country,
      countryCode: updated[0].countryCode || "PH",
      language: updated[0].language || updated[0].preferredLanguage || "en",
      currency: updated[0].currency || "PHP",
      timezone: updated[0].timezone || "Asia/Manila",
      onboardingCompleted: Boolean(updated[0].onboardingCompleted),
      updatedAt: updated[0].updatedAt,
    },
  });
});

phase1Routes.post("/profile/avatar", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const formData = await c.req.formData().catch(() => null);
  const rawFile = formData?.get("file");

  const isImageFile = (
    v: unknown
  ): v is { name: string; type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> } =>
    typeof v === "object" &&
    v !== null &&
    "arrayBuffer" in v &&
    "name" in v &&
    "type" in v &&
    "size" in v;

  if (!isImageFile(rawFile)) {
    return c.json({ error: "Image file is required." }, 400);
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(rawFile.type)) {
    return c.json({ error: "Only JPG, PNG, or WebP profile images are supported." }, 400);
  }
  if (rawFile.size <= 0 || rawFile.size > 2 * 1024 * 1024) {
    return c.json({ error: "Profile image must be under 2 MB." }, 400);
  }

  const avatarKey = `avatars/${authUser.id}/${Date.now()}_${sanitizeFileName(rawFile.name)}`;
  await c.env.R2.put(avatarKey, await rawFile.arrayBuffer(), {
    httpMetadata: { contentType: rawFile.type },
    customMetadata: { userId: authUser.id },
  });

  const nowIso = new Date().toISOString();
  await db
    .update(profiles)
    .set({ avatarKey, updatedAt: nowIso })
    .where(eq(profiles.id, authUser.id));

  return c.json({ avatarUrl: "/api/profile/avatar" }, 201);
});

phase1Routes.get("/profile/avatar", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const rows = await db
    .select({ avatarKey: profiles.avatarKey })
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);

  const key = rows[0]?.avatarKey;
  if (!key) {
    return c.json({ error: "No profile image uploaded." }, 404);
  }

  const obj = await c.env.R2.get(key);
  if (!obj) {
    return c.json({ error: "Profile image not found." }, 404);
  }

  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType || "image/png",
      "Cache-Control": "private, max-age=300",
    },
  });
});

// =============================================================================
// 2. User Preferences (GET /api/preferences, PATCH /api/preferences)
// =============================================================================
phase1Routes.get("/preferences", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const rows = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, authUser.id))
    .limit(1);

  return c.json({ preferences: rows[0] });
});

phase1Routes.patch("/preferences", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const body = await c.req.json().catch(() => null);
  const parsed = preferencesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid preferences.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const nowIso = new Date().toISOString();
  await db
    .update(userPreferences)
    .set({
      ...(parsed.data.language ? { language: parsed.data.language } : {}),
      ...(parsed.data.currency ? { currency: parsed.data.currency } : {}),
      ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
      ...(parsed.data.theme ? { theme: parsed.data.theme } : {}),
      updatedAt: nowIso,
    })
    .where(eq(userPreferences.userId, authUser.id));

  if (parsed.data.language || parsed.data.currency || parsed.data.timezone) {
    await db
      .update(profiles)
      .set({
        ...(parsed.data.language
          ? { language: parsed.data.language, preferredLanguage: parsed.data.language }
          : {}),
        ...(parsed.data.currency ? { currency: parsed.data.currency } : {}),
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
        updatedAt: nowIso,
      })
      .where(eq(profiles.id, authUser.id));
  }

  const updated = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, authUser.id))
    .limit(1);

  return c.json({ preferences: updated[0] });
});

// =============================================================================
// 3. Onboarding Progress & Completion (GET /api/onboarding, PUT /api/onboarding)
// =============================================================================
phase1Routes.get("/onboarding", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const rows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, authUser.id))
    .limit(1);
  const p = rows[0];
  const userWorkspaces = await listUserWorkspaces(db, authUser, false);

  return c.json({
    onboarding: {
      step: p.onboardingStep || 1,
      completed: Boolean(p.onboardingCompleted),
      language: p.language || p.preferredLanguage || "en",
      country: p.country || "Philippines",
      countryCode: p.countryCode || "PH",
      currency: p.currency || "PHP",
      draft: p.onboardingDraft ? JSON.parse(p.onboardingDraft) : null,
      existingWorkspaces: userWorkspaces,
    },
  });
});

phase1Routes.put("/onboarding", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  await ensureUserProfileAndPreferences(db, authUser);

  const body = await c.req.json().catch(() => null);
  const parsed = onboardingUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid onboarding data.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const data = parsed.data;
  const nowIso = new Date().toISOString();

  await db
    .update(profiles)
    .set({
      onboardingStep: data.step,
      ...(data.language
        ? { language: data.language, preferredLanguage: data.language }
        : {}),
      ...(data.country ? { country: data.country } : {}),
      ...(data.countryCode ? { countryCode: data.countryCode.toUpperCase() } : {}),
      ...(data.currency ? { currency: data.currency } : {}),
      onboardingDraft: JSON.stringify(data),
      updatedAt: nowIso,
    })
    .where(eq(profiles.id, authUser.id));

  if (data.language || data.currency) {
    await db
      .update(userPreferences)
      .set({
        ...(data.language ? { language: data.language } : {}),
        ...(data.currency ? { currency: data.currency } : {}),
        updatedAt: nowIso,
      })
      .where(eq(userPreferences.userId, authUser.id));
  }

  if (!data.completed) {
    return c.json({
      saved: true,
      step: data.step,
      completed: false,
    });
  }

  // Complete onboarding: idempotently create Personal Desk and optionally Business Desk
  const choice = data.workspaceChoice || "both";
  let personalWs = null;
  let businessWs = null;

  if (choice === "personal" || choice === "both") {
    personalWs = await ensurePersonalWorkspace(db, authUser, {
      countryCode: data.countryCode || "PH",
      currency: data.currency || "PHP",
      language: data.language || "en",
    });
  }

  if (choice === "business" || choice === "both") {
    const bizName = data.businessName?.trim();
    if (!bizName) {
      return c.json({ error: "Business name is required to create a Business Desk." }, 400);
    }
    const existingList = await listUserWorkspaces(db, authUser, false);
    const duplicateSameName = existingList.find(
      (w) => w.type === "business" && w.name.toLowerCase() === bizName.toLowerCase()
    );
    businessWs =
      duplicateSameName ||
      (await createBusinessWorkspace(db, authUser, {
        name: bizName,
        businessCategory: data.businessCategory || "Other",
        countryCode: data.businessCountryCode || data.countryCode || "PH",
        currency: data.businessCurrency || data.currency || "PHP",
        description: data.businessDescription,
        preferredLanguage: data.language || "en",
      }));
  }

  const activeId = personalWs?.id || businessWs?.id || null;
  await db
    .update(profiles)
    .set({
      onboardingCompleted: true,
      onboardingStep: 8,
      updatedAt: nowIso,
    })
    .where(eq(profiles.id, authUser.id));

  if (activeId) {
    await db
      .update(userPreferences)
      .set({ activeWorkspaceId: activeId, updatedAt: nowIso })
      .where(eq(userPreferences.userId, authUser.id));
  }

  const allWorkspaces = await listUserWorkspaces(db, authUser, false);

  return c.json({
    saved: true,
    completed: true,
    activeWorkspaceId: activeId,
    workspaces: allWorkspaces,
  });
});

// =============================================================================
// 4. Workspaces Management & Active Workspace Switcher
// Note: `/workspaces/active` MUST be declared before `/workspaces/:id`
// =============================================================================
phase1Routes.get("/workspaces", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const includeArchived = c.req.query("includeArchived") !== "false";
  const list = await listUserWorkspaces(db, authUser, includeArchived);
  return c.json({ workspaces: list });
});

phase1Routes.post("/workspaces", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const body = await c.req.json().catch(() => null);
  const parsed = workspaceCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid workspace details.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  if (parsed.data.type === "personal") {
    const ws = await ensurePersonalWorkspace(db, authUser, {
      countryCode: parsed.data.countryCode,
      currency: parsed.data.currency,
      language: parsed.data.preferredLanguage,
    });
    return c.json({ workspace: ws }, 201);
  }

  const ws = await createBusinessWorkspace(db, authUser, {
    name: parsed.data.name,
    businessCategory: parsed.data.businessCategory,
    countryCode: parsed.data.countryCode,
    currency: parsed.data.currency,
    description: parsed.data.description,
    preferredLanguage: parsed.data.preferredLanguage,
  });

  return c.json({ workspace: ws }, 201);
});

phase1Routes.get("/workspaces/active", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const result = await getActiveWorkspace(db, authUser);
  return c.json(result);
});

phase1Routes.put("/workspaces/active", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const body = await c.req.json().catch(() => null);
  const parsed = activeWorkspaceUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "A valid workspaceId is required." }, 400);
  }

  const result = await setActiveWorkspace(db, authUser, parsed.data.workspaceId);
  return c.json(result);
});

phase1Routes.get("/workspaces/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const details = await getWorkspaceDetails(db, authUser, c.req.param("id"));
  return c.json(details);
});

phase1Routes.patch("/workspaces/:id", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");

  const body = await c.req.json().catch(() => null);
  const parsed = workspaceUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid workspace update.", details: parsed.error.flatten().fieldErrors },
      400
    );
  }

  const updated = await updateWorkspaceDetails(
    db,
    authUser,
    c.req.param("id"),
    parsed.data
  );
  return c.json({ workspace: updated });
});

phase1Routes.post("/workspaces/:id/archive", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const result = await archiveWorkspace(db, authUser, c.req.param("id"));
  return c.json(result);
});

phase1Routes.post("/workspaces/:id/restore", async (c) => {
  const db = drizzle(c.env.DB, { schema });
  const authUser = c.get("authUser");
  const result = await restoreWorkspace(db, authUser, c.req.param("id"));
  return c.json(result);
});
