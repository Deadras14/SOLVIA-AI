# SOLVIA AI — Phase 2 AI Assistant Architecture

## Overview
SOLVIA's Phase 2 AI system runs server-side inside **Cloudflare Workers + Hono**, storing conversations, messages, structured payloads, feedback, and usage telemetry in **Cloudflare D1**, and executing inference through a provider-independent adapter targeting **Cloudflare Workers AI** (`env.AI`) or **Mock AI Provider** (`AI_MODE=mock`).

## Core Components (`src/lib/ai/`)
- `ai-model-config.ts`: Configurable primary (`@cf/zai-org/glm-4.7-flash`) and secondary (`@cf/aisingapore/gemma-sea-lion-v4-27b-it`) model catalog with capability flags (`supportsStreaming`, `supportsJsonMode`, `supportsToolCalls`).
- `ai-language.ts`: Automatic English, Filipino, and Taglish detection with explicit language preference override.
- `ai-prompts.ts`: SOLVIA personality, Personal Desk vs. Business Desk framing, anti-prompt-injection rules, and medical/legal/tax/financial disclaimers.
- `ai-context.ts`: Bounded context window (`AI_MAX_HISTORY_MESSAGES=12`), secret-free metadata assembly, and PII redaction.
- `ai-validation.ts`: Server-side Zod validation for structured outputs (`text`, `explanation`, `checklist`, `plan`, `action_proposal`) with internal reasoning field stripping.
- `ai-stream.ts`: Server-Sent Events (SSE) formatting and Workers AI stream line parsing.
- `providers/workers-ai-provider.ts` & `providers/mock-ai-provider.ts`: Unified `Phase2AIProvider` interface. Live failures never silently fall back to mock responses.
- `tools/`: Strict schema-validated, read-only tool registry (`get_current_workspace`, `get_user_preferences`, `search_current_conversation`, `propose_user_action`).
