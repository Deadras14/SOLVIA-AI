import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { messages } from "../../../../worker/db/schema";
import type { AIToolDefinition } from "./tool-types";

export const conversationSearchTool: AIToolDefinition = {
  name: "search_current_conversation",
  description:
    "Searches messages belonging strictly to the current authorized conversation (read-only).",
  readOnly: true,
  inputSchema: z
    .object({
      query: z.string().trim().min(1).max(120),
    })
    .strict(),
  async execute(input, ctx) {
    const rows = await ctx.db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, ctx.conversationId),
          eq(messages.workspaceId, ctx.workspace.workspaceId)
        )
      );

    const q = input.query.toLowerCase();
    const matches = rows
      .filter((r) => r.content.toLowerCase().includes(q))
      .slice(-5);

    return { matches };
  },
};
