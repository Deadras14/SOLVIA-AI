export type AIErrorCode =
  | "PROVIDER_UNAVAILABLE"
  | "MODEL_UNAVAILABLE"
  | "RATE_LIMITED"
  | "DAILY_LIMIT_REACHED"
  | "INVALID_RESPONSE"
  | "INVALID_STRUCTURED_OUTPUT"
  | "TIMEOUT"
  | "CANCELLED"
  | "OVERSIZED_INPUT"
  | "LIVE_NOT_CONFIGURED"
  | "TOOL_REJECTED"
  | "DATABASE_SAVE_FAILED";

export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly status: number;
  readonly userMessage: string;

  constructor(code: AIErrorCode, status: number, userMessage: string, internalMessage?: string) {
    super(internalMessage || userMessage);
    this.name = "AIError";
    this.code = code;
    this.status = status;
    this.userMessage = userMessage;
  }
}
