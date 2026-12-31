import { z } from "zod";
import { AIError } from "./ai-errors";

export const checklistPayloadSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(400).optional(),
  items: z.array(z.string().min(1).max(240)).min(1).max(20),
});

export const planPayloadSchema = z.object({
  title: z.string().min(1).max(160),
  goal: z.string().min(1).max(300),
  steps: z.array(z.string().min(1).max(260)).min(1).max(15),
  estimated_duration: z.string().max(80).optional(),
});

export const actionProposalPayloadSchema = z.object({
  action_type: z.string().min(1).max(80),
  summary: z.string().min(1).max(300),
  payload: z.record(z.unknown()),
  requires_confirmation: z.literal(true).default(true),
  status: z.enum(["pending_review", "edited", "cancelled"]).default("pending_review"),
});

export const structuredAIOutputSchema = z.object({
  response_type: z.enum(["text", "explanation", "checklist", "plan", "action_proposal"]),
  message: z.string().min(1),
  language: z.enum(["en", "fil", "taglish"]),
  suggested_actions: z.array(z.string().max(120)).max(6).default([]),
  requires_confirmation: z.boolean().default(false),
  checklist: checklistPayloadSchema.optional(),
  plan: planPayloadSchema.optional(),
  action_proposal: actionProposalPayloadSchema.optional(),
});

export type StructuredAIOutput = z.infer<typeof structuredAIOutputSchema>;

/**
 * Validates AI-generated JSON strictly on the server and strips any model-internal
 * reasoning fields (e.g., `reasoning`, `thoughts`, `chain_of_thought`).
 */
export function validateStructuredAIOutput(raw: unknown): StructuredAIOutput {
  if (typeof raw === "object" && raw !== null) {
    const cleaned = { ...(raw as Record<string, unknown>) };
    delete cleaned.reasoning;
    delete cleaned.thoughts;
    delete cleaned.chain_of_thought;
    delete cleaned.system_prompt;

    const parsed = structuredAIOutputSchema.safeParse(cleaned);
    if (parsed.success) {
      return parsed.data;
    }
  }

  throw new AIError(
    "INVALID_STRUCTURED_OUTPUT",
    502,
    "The AI returned an invalid structured format. Please try again."
  );
}
