import { z } from "zod";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { schema } from "../../../../worker/db/schema";
import type { AuthorizedWorkspaceContext } from "../../../../worker/lib/auth-guard";

export interface ToolExecutionContext {
  db: DrizzleD1Database<typeof schema>;
  workspace: AuthorizedWorkspaceContext;
  conversationId: string;
}

export interface AIToolDefinition<TInput extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: TInput;
  execute(
    input: z.infer<TInput>,
    ctx: ToolExecutionContext
  ): Promise<Record<string, unknown>>;
}
