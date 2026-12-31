// AI action proposals: draft → explicit user approval → tool execution.
// Nothing is written to personal tables until approveProposal() is called.

import { and, desc, eq, isNull } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import {
  assistantActionProposals,
  auditLogs,
  documentExtractions,
  documents,
  personalExpenses,
  personalReminders,
  personalTasks,
  schema,
} from "../../../worker/db/schema";
import { parseAmountToMinor, formatMinor } from "@/lib/personal/money";
import {
  addDaysToDateString,
  dateStringInTz,
  localDateTimeToUtcIso,
  normalizeTimeZone,
} from "@/lib/personal/timezone";
import { serializeProposal } from "./serialize";
import { executePersonalTool, resolvePersonalDocument } from "./tools";
import { toolExpensePayloadSchema, toolReminderPayloadSchema, toolTaskPayloadSchema } from "./validation";
import type { LanguageCode } from "@/types/domain";
import type { PersonalToolName } from "@/lib/personal/constants";

export type PersonalProposalRow = typeof assistantActionProposals.$inferSelect;

export interface ProposalScope {
  workspaceId: string;
  ownerUserId: string;
}

export async function writeAudit(
  db: DrizzleD1Database<typeof schema>,
  input: {
    userId: string;
    workspaceId: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  const nowIso = new Date().toISOString();
  await db
    .insert(auditLogs)
    .values({
      id: crypto.randomUUID(),
      userId: input.userId,
      workspaceId: input.workspaceId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      metadata: JSON.stringify(input.metadata ?? {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .catch(() => null);
}

export async function createProposal(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  input: {
    toolName: PersonalToolName;
    payload: Record<string, unknown>;
    summary: string;
    language: LanguageCode;
    source: "natural_language" | "document" | "assistant";
    sourceDocumentId?: string | null;
  }
): Promise<PersonalProposalRow> {
  const nowIso = new Date().toISOString();
  const row: PersonalProposalRow = {
    id: crypto.randomUUID(),
    workspaceId: scope.workspaceId,
    ownerUserId: scope.ownerUserId,
    toolName: input.toolName,
    payloadJson: JSON.stringify(input.payload),
    summary: input.summary,
    language: input.language,
    source: input.source,
    sourceDocumentId: input.sourceDocumentId ?? null,
    status: "pending",
    resultResourceId: null,
    errorMessage: null,
    resolvedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.insert(assistantActionProposals).values(row);
  return row;
}

export async function listProposals(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  status: "pending" | "approved" | "cancelled" | "failed" | "all",
  limit = 25
) {
  const conditions = [
    eq(assistantActionProposals.workspaceId, scope.workspaceId),
    eq(assistantActionProposals.ownerUserId, scope.ownerUserId),
  ];
  if (status !== "all") conditions.push(eq(assistantActionProposals.status, status));
  const rows = await db
    .select()
    .from(assistantActionProposals)
    .where(and(...conditions))
    .orderBy(desc(assistantActionProposals.createdAt))
    .limit(limit);
  return rows.map(serializeProposal);
}

export async function getOwnedProposal(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  proposalId: string
): Promise<PersonalProposalRow | null> {
  const rows = await db
    .select()
    .from(assistantActionProposals)
    .where(
      and(
        eq(assistantActionProposals.id, proposalId),
        eq(assistantActionProposals.workspaceId, scope.workspaceId),
        eq(assistantActionProposals.ownerUserId, scope.ownerUserId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Validates a tool payload (used for both creation and edited approval). */
export function validateToolPayload(toolName: string, payload: unknown) {
  if (toolName === "create_personal_task") return toolTaskPayloadSchema.safeParse(payload);
  if (toolName === "create_personal_expense") return toolExpensePayloadSchema.safeParse(payload);
  if (toolName === "create_personal_reminder") return toolReminderPayloadSchema.safeParse(payload);
  return null;
}

export type ApproveResult =
  | {
      ok: true;
      proposal: ReturnType<typeof serializeProposal>;
      resource: { type: string; id: string; record: Record<string, unknown> };
    }
  | { ok: false; status: 400 | 404 | 409 | 500; code: string; error: string; details?: unknown };

export async function approveProposal(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  proposalId: string,
  editedPayload?: Record<string, unknown>
): Promise<ApproveResult> {
  const proposal = await getOwnedProposal(db, scope, proposalId);
  if (!proposal) {
    return { ok: false, status: 404, code: "NOT_FOUND", error: "Proposal not found." };
  }
  if (proposal.status !== "pending") {
    return {
      ok: false,
      status: 409,
      code: "PROPOSAL_ALREADY_RESOLVED",
      error: `This proposal was already ${proposal.status}.`,
    };
  }

  let original: Record<string, unknown> = {};
  try {
    original = JSON.parse(proposal.payloadJson) as Record<string, unknown>;
  } catch {
    original = {};
  }
  const candidate = editedPayload ? { ...original, ...editedPayload } : original;

  const parsed = validateToolPayload(proposal.toolName, candidate);
  if (!parsed) {
    return { ok: false, status: 400, code: "UNSUPPORTED_TOOL", error: "Unsupported tool for this proposal." };
  }
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "The proposal contains invalid or incomplete fields.",
      details: parsed.error.flatten().fieldErrors,
    };
  }

  const result = await executePersonalTool(db, proposal.toolName, parsed.data, {
    workspaceId: scope.workspaceId,
    ownerUserId: scope.ownerUserId,
    approved: true,
  });

  if (!result.ok) {
    if (result.code === "VALIDATION_ERROR") {
      return { ok: false, status: 400, code: result.code, error: result.error, details: result.details };
    }
    if (result.code === "NOT_FOUND") {
      return { ok: false, status: 400, code: result.code, error: result.error };
    }
    return { ok: false, status: 500, code: result.code, error: result.error };
  }

  const nowIso = new Date().toISOString();
  const updated = await db
    .update(assistantActionProposals)
    .set({
      status: "approved",
      payloadJson: JSON.stringify(parsed.data),
      resultResourceId: result.resourceId,
      resolvedAt: nowIso,
      updatedAt: nowIso,
    })
    .where(
      and(
        eq(assistantActionProposals.id, proposal.id),
        eq(assistantActionProposals.workspaceId, scope.workspaceId),
        eq(assistantActionProposals.ownerUserId, scope.ownerUserId),
        eq(assistantActionProposals.status, "pending")
      )
    )
    .returning();

  if (updated.length === 0) {
    // Lost a race with another approval/cancel: roll back the created resource.
    await rollbackCreatedResource(db, result.resourceType, result.resourceId);
    return {
      ok: false,
      status: 409,
      code: "PROPOSAL_ALREADY_RESOLVED",
      error: "This proposal was already resolved.",
    };
  }

  await writeAudit(db, {
    userId: scope.ownerUserId,
    workspaceId: scope.workspaceId,
    action: `ai_proposal.approved.${result.toolName}`,
    resourceType: result.resourceType,
    resourceId: result.resourceId,
    metadata: { proposalId: proposal.id, source: proposal.source },
  });

  return {
    ok: true,
    proposal: serializeProposal(updated[0]),
    resource: { type: result.resourceType, id: result.resourceId, record: result.record },
  };
}

async function rollbackCreatedResource(
  db: DrizzleD1Database<typeof schema>,
  resourceType: string,
  resourceId: string
) {
  try {
    if (resourceType === "reminder") {
      await db.delete(personalReminders).where(eq(personalReminders.id, resourceId));
    } else if (resourceType === "task") {
      await db.delete(personalTasks).where(eq(personalTasks.id, resourceId));
    } else if (resourceType === "expense") {
      await db.delete(personalExpenses).where(eq(personalExpenses.id, resourceId));
    }
  } catch {
    // best-effort
  }
}

export async function cancelProposal(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  proposalId: string
):
  Promise<
    | { ok: true; proposal: ReturnType<typeof serializeProposal> }
    | { ok: false; status: 404 | 409; code: string; error: string }
  > {
  const proposal = await getOwnedProposal(db, scope, proposalId);
  if (!proposal) {
    return { ok: false, status: 404, code: "NOT_FOUND", error: "Proposal not found." };
  }
  if (proposal.status === "approved" || proposal.status === "failed") {
    return {
      ok: false,
      status: 409,
      code: "PROPOSAL_ALREADY_RESOLVED",
      error: `This proposal was already ${proposal.status} and cannot be cancelled.`,
    };
  }
  if (proposal.status === "cancelled") {
    return { ok: true, proposal: serializeProposal(proposal) };
  }
  const nowIso = new Date().toISOString();
  const updated = await db
    .update(assistantActionProposals)
    .set({ status: "cancelled", resolvedAt: nowIso, updatedAt: nowIso })
    .where(
      and(
        eq(assistantActionProposals.id, proposal.id),
        eq(assistantActionProposals.status, "pending")
      )
    )
    .returning();
  if (updated.length === 0) {
    const fresh = await getOwnedProposal(db, scope, proposalId);
    if (fresh?.status === "cancelled") {
      return { ok: true, proposal: serializeProposal(fresh) };
    }
    return {
      ok: false,
      status: 409,
      code: "PROPOSAL_ALREADY_RESOLVED",
      error: "This proposal was already resolved.",
    };
  }
  await writeAudit(db, {
    userId: scope.ownerUserId,
    workspaceId: scope.workspaceId,
    action: "ai_proposal.cancelled",
    resourceType: "proposal",
    resourceId: proposal.id,
  });
  return { ok: true, proposal: serializeProposal(updated[0]) };
}

// =============================================================================
// Document Intelligence → Personal Desk proposals (Phase 3 connection)
// =============================================================================
export interface DocumentSuggestion {
  documentId: string;
  fileName: string;
  documentType: string;
  issuer: string | null;
  amountDueMinor: number | null;
  dueDate: string | null;
  transactionDate: string | null;
  summary: string | null;
  isDemoExtraction: boolean;
}

type ExtractionFieldMap = Record<string, unknown>;

function unwrapExtractionValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "object" && "value" in (value as Record<string, unknown>)) {
    const inner = (value as Record<string, unknown>).value;
    if (typeof inner === "string" || typeof inner === "number") return inner;
  }
  return null;
}

function pickField(fields: ExtractionFieldMap, keys: string[]): string | number | null {
  for (const key of keys) {
    if (key in fields) {
      const v = unwrapExtractionValue(fields[key]);
      if (v !== null && String(v).trim() !== "") return v;
    }
  }
  return null;
}

function toAmountMinor(value: string | number | null): number | null {
  if (value === null) return null;
  if (typeof value === "number") return parseAmountToMinor(value);
  const cleaned = value.replace(/[^\d.,-]/g, "").replace(/,/g, "");
  const dotCount = (cleaned.match(/\./g) || []).length;
  if (dotCount > 1) {
    // e.g. "1.234.56" → treat dots as thousand separators
    return parseAmountToMinor(cleaned.replace(/\./g, ""));
  }
  return parseAmountToMinor(cleaned);
}

function toDateString(value: string | number | null): string | null {
  if (value === null) return null;
  const s = String(value).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return iso[1];
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

export async function getDocumentSuggestion(
  db: DrizzleD1Database<typeof schema>,
  workspaceId: string,
  documentId: string
): Promise<DocumentSuggestion | null> {
  const docRows = await db
    .select()
    .from(documents)
    .where(
      and(eq(documents.id, documentId), eq(documents.workspaceId, workspaceId), isNull(documents.deletedAt))
    )
    .limit(1);
  const doc = docRows[0];
  if (!doc) return null;

  const extractionRows = await db
    .select()
    .from(documentExtractions)
    .where(
      and(
        eq(documentExtractions.documentId, doc.id),
        eq(documentExtractions.workspaceId, workspaceId)
      )
    )
    .orderBy(desc(documentExtractions.extractionVersion))
    .limit(1);
  const extraction = extractionRows[0];

  let fields: ExtractionFieldMap = {};
  let summary: string | null = doc.extractedSummary ?? null;
  if (extraction) {
    try {
      const parsed = JSON.parse(extraction.extractedDataJson) as {
        fields?: ExtractionFieldMap;
      };
      if (parsed.fields && typeof parsed.fields === "object") fields = parsed.fields;
    } catch {
      fields = {};
    }
    if (extraction.summary) summary = extraction.summary;
  } else if (doc.extractedFields) {
    try {
      const parsed = JSON.parse(doc.extractedFields) as ExtractionFieldMap;
      if (parsed && typeof parsed === "object") fields = parsed;
    } catch {
      fields = {};
    }
  }

  const issuerRaw = pickField(fields, [
    "issuer",
    "issuer_name",
    "merchant",
    "merchant_name",
    "vendor",
    "supplier",
    "provider",
    "business_name",
    "from",
  ]);
  const amountRaw = pickField(fields, [
    "amount_due",
    "amountDue",
    "total",
    "amount",
    "total_amount",
    "amountPhp",
    "grand_total",
  ]);
  const dueRaw = pickField(fields, ["due_date", "dueDate", "payment_due_date", "due"]);
  const dateRaw = pickField(fields, [
    "transaction_date",
    "issue_date",
    "invoice_date",
    "date",
    "receipt_date",
  ]);

  return {
    documentId: doc.id,
    fileName: doc.originalFilename || doc.fileName,
    documentType: doc.documentType,
    issuer: issuerRaw !== null ? String(issuerRaw).trim() : null,
    amountDueMinor: toAmountMinor(amountRaw),
    dueDate: toDateString(dueRaw),
    transactionDate: toDateString(dateRaw),
    summary,
    isDemoExtraction: doc.isDemoExtraction,
  };
}

const DOC_CATEGORY_RULES: Array<[string, RegExp]> = [
  ["Utilities", /\b(meralco|electric|kuryente|water|tubig|maynilad|manila water|pldt|globe|smart|converge|internet|fiber|utility)\b/i],
  ["Groceries", /\b(grocery|groceries|supermarket|puregold|sm markets|robinsons|rustan|palengke)\b/i],
  ["Healthcare", /\b(pharmacy|watsons|rose pharmacy|medicine|gamot|clinic|hospital|doctor|lab)\b/i],
  ["Transportation", /\b(grab|angkas|taxi|fuel|gasoline|petron|shell|caltex|fare)\b/i],
  ["Housing", /\b(rent|condo|association dues|hoa)\b/i],
];

function guessDocumentCategory(text: string): string {
  for (const [category, regex] of DOC_CATEGORY_RULES) {
    if (regex.test(text)) return category;
  }
  return "Other";
}

export interface DocumentProposalOutcome {
  proposals: Array<ReturnType<typeof serializeProposal>>;
  skipped: Array<{ type: string; reason: string }>;
}

/**
 * Creates PENDING proposals from reviewed document extraction data.
 * No task, expense, or reminder is created here — each type must be approved
 * separately by the user.
 */
export async function createDocumentProposals(
  db: DrizzleD1Database<typeof schema>,
  scope: ProposalScope,
  suggestion: DocumentSuggestion,
  types: Array<"expense" | "reminder" | "task">,
  options: { timezone: string; language: LanguageCode; now: Date }
): Promise<DocumentProposalOutcome> {
  const tz = normalizeTimeZone(options.timezone);
  const today = dateStringInTz(options.now, tz);
  const label = suggestion.issuer?.replace(/\s*\(sample\)\s*/i, "").trim() || suggestion.fileName.replace(/\.[a-z0-9]+$/i, "");
  const docKind = suggestion.documentType === "bill" || suggestion.documentType === "invoice" ? "bill" : "document";
  const category = guessDocumentCategory(`${label} ${suggestion.fileName} ${suggestion.summary ?? ""}`);
  const fileNote = `Created from document “${suggestion.fileName}”${suggestion.isDemoExtraction ? " (demo extraction — verify figures)" : ""}.`;
  const proposals: Array<ReturnType<typeof serializeProposal>> = [];
  const skipped: Array<{ type: string; reason: string }> = [];

  for (const type of types) {
    if (type === "expense") {
      if (!suggestion.amountDueMinor) {
        skipped.push({ type, reason: "No clear amount was found in this document's extracted fields." });
        continue;
      }
      const payload = {
        description: suggestion.issuer ? `${label} ${docKind}` : label,
        amountMinor: suggestion.amountDueMinor,
        currency: "PHP",
        category,
        paymentMethod: "other",
        transactionDate: suggestion.transactionDate ?? today,
        documentId: suggestion.documentId,
        notes: fileNote,
      };
      const parsed = toolExpensePayloadSchema.safeParse(payload);
      if (!parsed.success) {
        skipped.push({ type, reason: "Extracted amount could not be validated." });
        continue;
      }
      const row = await createProposal(db, scope, {
        toolName: "create_personal_expense",
        payload: parsed.data as unknown as Record<string, unknown>,
        summary: `Expense from document: ${label} · ${formatMinor(suggestion.amountDueMinor)} · ${category}`,
        language: options.language,
        source: "document",
        sourceDocumentId: suggestion.documentId,
      });
      proposals.push(serializeProposal(row));
    } else if (type === "reminder") {
      if (!suggestion.dueDate) {
        skipped.push({ type, reason: "No due date was found in this document's extracted fields." });
        continue;
      }
      const remindAt = localDateTimeToUtcIso(suggestion.dueDate, "09:00", tz);
      if (new Date(remindAt).getTime() <= options.now.getTime()) {
        skipped.push({
          type,
          reason: `The due date on this document (${suggestion.dueDate}) has already passed, so no reminder was proposed.`,
        });
        continue;
      }
      const title = suggestion.documentType === "receipt" ? `Review payment for ${label}` : `Pay ${label} bill`;
      const payload = {
        title,
        description: `Due ${suggestion.dueDate} (from ${suggestion.fileName}). ${fileNote}`,
        remindAt,
        timezone: tz,
        repeatRule: { frequency: "none" },
        documentId: suggestion.documentId,
      };
      const parsed = toolReminderPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        skipped.push({ type, reason: "Reminder could not be validated." });
        continue;
      }
      const row = await createProposal(db, scope, {
        toolName: "create_personal_reminder",
        payload: parsed.data as unknown as Record<string, unknown>,
        summary: `Reminder from document: ${title} · due ${suggestion.dueDate} at 9:00 AM (${tz})`,
        language: options.language,
        source: "document",
        sourceDocumentId: suggestion.documentId,
      });
      proposals.push(serializeProposal(row));
    } else {
      const hasDue = Boolean(suggestion.dueDate);
      const title =
        suggestion.documentType === "bill" && suggestion.issuer
          ? `Pay ${label} bill`
          : suggestion.documentType === "receipt" && suggestion.issuer
          ? `Review receipt from ${label}`
          : `Review document: ${suggestion.fileName}`;
      const dueAt = hasDue
        ? localDateTimeToUtcIso(suggestion.dueDate as string, "09:00", tz)
        : null;
      const payload = {
        title,
        description: fileNote,
        category: suggestion.documentType === "bill" || suggestion.documentType === "invoice" ? "Bills" : "Finance",
        priority: hasDue ? "high" : "medium",
        status: "pending",
        dueAt,
      };
      const parsed = toolTaskPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        skipped.push({ type, reason: "Task could not be validated." });
        continue;
      }
      const row = await createProposal(db, scope, {
        toolName: "create_personal_task",
        payload: parsed.data as unknown as Record<string, unknown>,
        summary: `Task from document: ${title}${dueAt ? ` · due ${suggestion.dueDate}` : ""}`,
        language: options.language,
        source: "document",
        sourceDocumentId: suggestion.documentId,
      });
      proposals.push(serializeProposal(row));
    }
  }

  return { proposals, skipped };
}

/** Used when a reminder proposal links a document: exposes the doc label for summaries. */
export async function verifyDocumentForWorkspace(
  db: DrizzleD1Database<typeof schema>,
  workspaceId: string,
  documentId: string | null | undefined
) {
  return resolvePersonalDocument(db, workspaceId, documentId);
}

export function futureDateFromNow(now: Date, tz: string, days: number): string {
  return addDaysToDateString(dateStringInTz(now, tz), days);
}
