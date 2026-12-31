import { z } from "zod";
import type { AIToolDefinition } from "./tool-types";

/**
 * Display-only proposal generator.
 * Phase 2 rule: NEVER executes mutations or writes to domain tables (tasks, sales, expenses, inventory).
 */
export const actionProposalTool: AIToolDefinition = {
  name: "propose_user_action",
  description:
    "Creates a display-only action proposal card for user review. Does not execute any write operation.",
  readOnly: true,
  inputSchema: z
    .object({
      actionType: z.enum(["plan_review", "checklist_draft", "message_draft"]),
      summary: z.string().trim().min(3).max(260),
      steps: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
    })
    .strict(),
  async execute(input) {
    return {
      proposal: {
        action_type: input.actionType,
        summary: input.summary,
        payload: { steps: input.steps },
        requires_confirmation: true,
        status: "pending_review",
        executed: false,
      },
    };
  },
};
