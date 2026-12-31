import { z } from "zod";
import { eq } from "drizzle-orm";
import { workspaces } from "../../../../worker/db/schema";
import type { AIToolDefinition } from "./tool-types";

export const workspaceContextTool: AIToolDefinition = {
  name: "get_current_workspace",
  description: "Returns authorized metadata for the currently active workspace (read-only).",
  readOnly: true,
  inputSchema: z.object({}).strict(),
  async execute(_input, ctx) {
    const rows = await ctx.db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        type: workspaces.type,
        businessCategory: workspaces.businessCategory,
        countryCode: workspaces.countryCode,
        currency: workspaces.currency,
        preferredLanguage: workspaces.preferredLanguage,
      })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspace.workspaceId))
      .limit(1);

    return { workspace: rows[0] || null };
  },
};
