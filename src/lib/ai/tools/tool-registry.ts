import { AIError } from "../ai-errors";
import { actionProposalTool } from "./action-proposal-tool";
import { conversationSearchTool } from "./conversation-search-tool";
import { preferencesTool } from "./preferences-tool";
import type { AIToolDefinition, ToolExecutionContext } from "./tool-types";
import { workspaceContextTool } from "./workspace-context-tool";

const REGISTERED_TOOLS: Record<string, AIToolDefinition> = {
  [workspaceContextTool.name]: workspaceContextTool,
  [preferencesTool.name]: preferencesTool,
  [conversationSearchTool.name]: conversationSearchTool,
  [actionProposalTool.name]: actionProposalTool,
};

export function listRegisteredTools() {
  return Object.values(REGISTERED_TOOLS).map((t) => ({
    name: t.name,
    description: t.description,
    readOnly: t.readOnly,
  }));
}

/**
 * Executes a registered Phase 2 tool with strict schema validation, timeout,
 * call-count limit, and rejection of unknown or unauthorized tools.
 */
export async function executeRegisteredTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext,
  options?: { currentCallCount?: number; maxToolCalls?: number; timeoutMs?: number }
): Promise<Record<string, unknown>> {
  const maxCalls = options?.maxToolCalls ?? 3;
  const currentCount = options?.currentCallCount ?? 0;

  if (currentCount >= maxCalls) {
    throw new AIError(
      "TOOL_REJECTED",
      400,
      "Maximum tool calls per request exceeded."
    );
  }

  const tool = REGISTERED_TOOLS[toolName];
  if (!tool) {
    throw new AIError(
      "TOOL_REJECTED",
      400,
      `Unknown or unauthorized tool "${toolName}" was rejected.`
    );
  }

  const parsed = tool.inputSchema.safeParse(rawArgs);
  if (!parsed.success) {
    throw new AIError(
      "TOOL_REJECTED",
      400,
      `Invalid input arguments for tool "${toolName}".`
    );
  }

  const timeoutMs = options?.timeoutMs ?? 5000;
  return Promise.race([
    tool.execute(parsed.data, ctx),
    new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new AIError("TIMEOUT", 504, `Tool "${toolName}" execution timed out.`)
          ),
        timeoutMs
      )
    ),
  ]);
}
