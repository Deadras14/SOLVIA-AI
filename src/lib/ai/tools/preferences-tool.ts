import { z } from "zod";
import { eq } from "drizzle-orm";
import { userPreferences } from "../../../../worker/db/schema";
import type { AIToolDefinition } from "./tool-types";

export const preferencesTool: AIToolDefinition = {
  name: "get_user_preferences",
  description: "Returns approved user language, currency, and timezone preferences (read-only).",
  readOnly: true,
  inputSchema: z.object({}).strict(),
  async execute(_input, ctx) {
    const rows = await ctx.db
      .select({
        language: userPreferences.language,
        currency: userPreferences.currency,
        timezone: userPreferences.timezone,
        theme: userPreferences.theme,
      })
      .from(userPreferences)
      .where(eq(userPreferences.userId, ctx.workspace.user.id))
      .limit(1);

    return {
      preferences: rows[0] || {
        language: "en",
        currency: "PHP",
        timezone: "Asia/Manila",
      },
    };
  },
};
