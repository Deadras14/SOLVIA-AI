// Typed client for the Phase 4 Personal Life Management API (`/api/personal/*`).
// All requests send the same-origin session cookie. In development Demo Mode the
// worker accepts the `X-Solvia-Demo: true` header exactly like the rest of the app.
// The backend resolves the caller's own Personal Desk from the session; the client
// never sends a trusted workspaceId or userId.

import type { RepeatRule } from "@/lib/personal/constants";
import { normalizeTimeZone } from "@/lib/personal/timezone";

export type { RepeatRule };

// ============================================================================
// Shared types
// ============================================================================

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "pending" | "in_progress" | "completed" | "archived";
export type ReminderStatus = "scheduled" | "completed" | "paused";
export type DeliveryChannel = "in_app" | "browser" | "email";
export type PersonalToolName =
  | "create_personal_task"
  | "create_personal_expense"
  | "create_personal_reminder";
export type LanguageCode = "en" | "fil" | "taglish";

export interface PersonalTask {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  category: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskListResponse {
  tasks: PersonalTask[];
  view: string;
  today: string;
  timezone: string;
}

export interface TaskInput {
  title?: string;
  description?: string | null;
  category?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueAt?: string | null;
}

export interface TaskListParams {
  view?: "all" | "today" | "upcoming" | "completed";
  q?: string;
  status?: TaskStatus | "open";
  priority?: TaskPriority;
  category?: string;
  sort?: "due_asc" | "due_desc" | "created_desc" | "created_asc" | "priority_desc" | "title_asc";
  date?: string;
  limit?: number;
}

export interface PersonalReminder {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  remindAt: string;
  timezone: string;
  repeatRule: RepeatRule;
  status: ReminderStatus;
  documentId: string | null;
  completedAt: string | null;
  lastNotifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderPreferences {
  inAppEnabled: boolean;
  browserEnabled: boolean;
  emailEnabled: boolean;
}

export interface DeliveryCapabilities {
  inApp: string;
  browser: string;
  email: "configured" | "not_configured";
}

export interface ReminderPreferencesResponse {
  reminderPreferences: ReminderPreferences;
  deliveryCapabilities: DeliveryCapabilities;
}

export interface ReminderListResponse {
  reminders: PersonalReminder[];
  reminderPreferences: ReminderPreferences;
  timezone: string;
  now: string;
}

export interface ReminderDelivery {
  id: string;
  reminderId: string;
  channel: DeliveryChannel;
  scheduledFor: string;
  status: "queued" | "sent" | "failed" | "skipped";
  attemptCount: number;
  lastError: string | null;
  sentAt: string | null;
  title: string | null;
  timezone: string | null;
}

export interface ReminderInput {
  title?: string;
  description?: string | null;
  remindAt?: string;
  remindAtLocal?: string;
  timezone?: string;
  repeatRule?: RepeatRule;
  documentId?: string | null;
  status?: ReminderStatus;
}

export interface PersonalExpense {
  id: string;
  workspaceId: string;
  description: string;
  amountMinor: number;
  currency: string;
  category: string;
  paymentMethod: string;
  transactionDate: string;
  documentId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryTotal {
  category: string;
  totalMinor: number;
  count: number;
}

export interface ExpenseSummary {
  totalMinor: number;
  count: number;
  currency: string;
  byCategory: CategoryTotal[];
}

export interface ExpenseListResponse {
  expenses: PersonalExpense[];
  summary: ExpenseSummary;
  timezone: string;
}

export interface ExpenseListParams {
  q?: string;
  category?: string;
  paymentMethod?: string;
  from?: string;
  to?: string;
  month?: string;
  sort?: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
  limit?: number;
}

export interface ExpenseInput {
  description?: string;
  amountMinor?: number;
  amount?: string | number;
  currency?: string;
  category?: string;
  paymentMethod?: string;
  transactionDate?: string;
  documentId?: string | null;
  notes?: string | null;
}

export interface BudgetCategory {
  id?: string;
  category: string;
  limitMinor: number;
}

export interface CategoryProgress {
  category: string;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number | null;
  overAllocation: boolean;
}

export interface BudgetProgress {
  totalLimitMinor: number;
  totalSpentMinor: number;
  remainingMinor: number;
  percentUsed: number | null;
  overBudget: boolean;
  unallocatedMinor: number;
  allocatedMinor: number;
  transactionCount: number;
  categories: CategoryProgress[];
  spentWithoutCategoryLimit: Array<{ category: string; spentMinor: number }>;
}

export interface PersonalBudget {
  id: string;
  workspaceId: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  totalLimitMinor: number;
  currency: string;
  status: "active" | "archived";
  categories: BudgetCategory[];
  createdAt: string;
  updatedAt: string;
  progress: BudgetProgress;
}

export interface BudgetTrend {
  month: string;
  totalMinor: number;
  count: number;
  categories: Array<{ category: string; totalMinor: number }>;
}

export interface BudgetListResponse {
  budgets: PersonalBudget[];
  trends?: BudgetTrend[];
  timezone: string;
}

export interface BudgetInput {
  name?: string;
  periodStart?: string;
  periodEnd?: string;
  totalLimitMinor?: number;
  currency?: string;
  status?: "active" | "archived";
  categories?: Array<{ category: string; limitMinor: number }>;
}

export interface CalendarEvent {
  id: string;
  kind: "task" | "reminder" | "activity";
  title: string;
  description?: string | null;
  startAt: string;
  endAt?: string | null;
  allDay?: boolean;
  status?: string;
  priority?: string;
  category?: string;
  meta?: Record<string, unknown>;
}

export interface CalendarResponse {
  events: CalendarEvent[];
  from: string;
  to: string;
  timezone: string;
}

export interface PersonalActivity {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  category: string;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityInput {
  title?: string;
  description?: string | null;
  category?: string;
  location?: string | null;
  startsAt?: string;
  endsAt?: string | null;
  startsAtLocal?: string;
  endsAtLocal?: string | null;
  timezone?: string;
  allDay?: boolean;
}

export interface AssistantProposal {
  id: string;
  workspaceId: string;
  toolName: PersonalToolName | string;
  payload: Record<string, unknown>;
  summary: string;
  language: string;
  source: "natural_language" | "document" | "assistant" | string;
  sourceDocumentId: string | null;
  status: "pending" | "approved" | "cancelled" | "failed";
  resultResourceId: string | null;
  errorMessage: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProposeResponse =
  | {
      type: "proposal";
      mode: string;
      reply: string;
      assumptions: string[];
      proposal: AssistantProposal;
    }
  | { type: "clarification"; mode: string; question: string; reply: string }
  | { type: "no_action"; mode: string; reply: string };

export interface ApproveResponse {
  proposal: AssistantProposal;
  resource: {
    type: "task" | "expense" | "reminder";
    id: string;
    record: Record<string, unknown>;
  };
}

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

export interface PersonalDocumentItem {
  id: string;
  fileName: string;
  documentType: string;
  category: string;
  processingStatus: string;
  pageCount: number | null;
  isDemoExtraction: boolean;
  extractedSummary: string | null;
  createdAt: string;
  suggestion: DocumentSuggestion | null;
}

export interface DocumentProposalResponse {
  proposals: AssistantProposal[];
  skipped: Array<{ type: string; reason: string }>;
  reviewNotice: string;
}

export interface SnapshotTaskItem {
  title: string;
  status?: string;
  priority?: string;
  dueAt?: string | null;
  completedAt?: string | null;
}

export interface DailySnapshot {
  kind: "daily";
  date: string;
  timezone: string;
  rangeStartUtc: string;
  rangeEndUtc: string;
  tasksScheduled: { count: number; completedCount: number; items: SnapshotTaskItem[] };
  tasksCompleted: { count: number; items: SnapshotTaskItem[] };
  remindersUpcoming: {
    count: number;
    items: Array<{ title: string; remindAt: string; status: string }>;
  };
  expenses: {
    count: number;
    totalMinor: number;
    currency: string;
    byCategory: Array<{ category: string; totalMinor: number; count: number }>;
  };
  budgets: Array<{
    name: string;
    periodStart: string;
    periodEnd: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    percentUsed: number | null;
    overBudget: boolean;
  }>;
}

export interface WeeklySnapshot {
  kind: "weekly";
  weekStart: string;
  weekEnd: string;
  timezone: string;
  rangeStartUtc: string;
  rangeEndUtc: string;
  tasksCompleted: { count: number; items: SnapshotTaskItem[] };
  remainingTasks: {
    count: number;
    byStatus: Record<string, number>;
    items: SnapshotTaskItem[];
  };
  upcomingDeadlines: { count: number; items: SnapshotTaskItem[] };
  spending: {
    count: number;
    totalMinor: number;
    currency: string;
    byCategory: Array<{ category: string; totalMinor: number; count: number }>;
  };
  budgetProgress: Array<{
    name: string;
    periodStart: string;
    periodEnd: string;
    totalLimitMinor: number;
    spentMinor: number;
    remainingMinor: number;
    percentUsed: number | null;
    overBudget: boolean;
  }>;
}

export interface InsightView {
  kind: "daily" | "weekly";
  periodStart: string;
  periodEnd: string;
  language: string;
  summaryText: string;
  snapshot: DailySnapshot | WeeklySnapshot;
  provider: string;
  model: string;
  isDemo: boolean;
  generatedAt: string | null;
  generated: boolean;
  generationCount: number;
}

export interface InsightGenerationInfo {
  usedLiveModel: boolean;
  provider: string;
  model: string;
  isDemo: boolean;
  fallbackReason: string | null;
  usageRecorded: boolean;
}

export interface InsightResponse {
  insight: InsightView;
}

export interface InsightGenerateResponse {
  insight: InsightView;
  generation: InsightGenerationInfo;
}

export interface PersonalOverview {
  today: string;
  timezone: string;
  month: string;
  cards: {
    tasksDueToday: number;
    completedTasks: { total: number; thisWeek: number };
    upcomingReminders: { count: number; overdue: number };
    monthlyExpenses: { totalMinor: number; count: number; month: string; currency: string };
  };
  todayTasks: PersonalTask[];
  completedThisWeekCount: number;
  upcomingReminders: PersonalReminder[];
  upcomingEvents: CalendarEvent[];
  recentExpenses: PersonalExpense[];
  budgets: PersonalBudget[];
  monthCategoryBreakdown: CategoryTotal[];
  recentDeliveries: ReminderDelivery[];
}

// ============================================================================
// Error handling
// ============================================================================

export class PersonalApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = "PersonalApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function firstFieldError(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const flat = details as {
    fieldErrors?: Record<string, string[] | undefined>;
    formErrors?: string[];
  };
  if (flat.formErrors && flat.formErrors.length > 0) return flat.formErrors[0];
  if (flat.fieldErrors) {
    for (const messages of Object.values(flat.fieldErrors)) {
      if (messages && messages.length > 0) return messages[0];
    }
  }
  return null;
}

export function errorMessage(error: unknown): string {
  if (error instanceof PersonalApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

// ============================================================================
// Request helper
// ============================================================================

export function getClientTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimeZone(tz || "Asia/Manila");
  } catch {
    return "Asia/Manila";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    "X-Solvia-Demo": "true",
    "X-Timezone": getClientTimeZone(),
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`/api/personal${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const body = (json ?? {}) as { error?: string; code?: string; details?: unknown };
    const fieldMessage = firstFieldError(body.details);
    const message =
      fieldMessage ||
      body.error ||
      (res.status === 401
        ? "Please sign in to use your Personal Desk."
        : `Request failed (${res.status}).`);
    throw new PersonalApiError(res.status, message, body.code, body.details);
  }
  return json as T;
}

function toQuery(params: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") qs.set(key, String(value));
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

// ============================================================================
// Overview
// ============================================================================

export const getOverview = () =>
  request<{ overview: PersonalOverview }>("/overview").then((r) => r.overview);

// ============================================================================
// Tasks
// ============================================================================

export function listTasks(params: TaskListParams = {}): Promise<TaskListResponse> {
  return request<TaskListResponse>(`/tasks${toQuery({ ...params })}`);
}

export const getTask = (id: string) =>
  request<{ task: PersonalTask }>(`/tasks/${encodeURIComponent(id)}`).then((r) => r.task);

export const createTask = (input: TaskInput) =>
  request<{ task: PersonalTask }>("/tasks", { method: "POST", body: input }).then((r) => r.task);

export const updateTask = (id: string, input: TaskInput) =>
  request<{ task: PersonalTask }>(`/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  }).then((r) => r.task);

export const deleteTask = (id: string) =>
  request<{ deleted: boolean; id: string }>(`/tasks/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

// ============================================================================
// Reminders
// ============================================================================

export function listReminders(
  params: { view?: "upcoming" | "all" | "completed"; q?: string } = {}
): Promise<ReminderListResponse> {
  return request<ReminderListResponse>(`/reminders${toQuery({ ...params })}`);
}

export const createReminder = (input: ReminderInput) =>
  request<{ reminder: PersonalReminder }>("/reminders", { method: "POST", body: input }).then(
    (r) => r.reminder
  );

export const updateReminder = (id: string, input: ReminderInput) =>
  request<{ reminder: PersonalReminder }>(`/reminders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  }).then((r) => r.reminder);

export const deleteReminder = (id: string) =>
  request<{ deleted: boolean; id: string }>(`/reminders/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

export const completeReminder = (id: string) =>
  request<{ reminder: PersonalReminder }>(`/reminders/${encodeURIComponent(id)}/complete`, {
    method: "POST",
  }).then((r) => r.reminder);

export const getReminderPreferences = () =>
  request<ReminderPreferencesResponse>("/reminders/preferences");

export const updateReminderPreferences = (patch: Partial<ReminderPreferences>) =>
  request<{ reminderPreferences: ReminderPreferences }>("/reminders/preferences", {
    method: "PATCH",
    body: patch,
  }).then((r) => r.reminderPreferences);

export const listDeliveries = () =>
  request<{ deliveries: ReminderDelivery[] }>("/reminders/deliveries").then((r) => r.deliveries);

// ============================================================================
// Expenses
// ============================================================================

export function listExpenses(params: ExpenseListParams = {}): Promise<ExpenseListResponse> {
  return request<ExpenseListResponse>(`/expenses${toQuery({ ...params })}`);
}

export const createExpense = (input: ExpenseInput) =>
  request<{ expense: PersonalExpense }>("/expenses", { method: "POST", body: input }).then(
    (r) => r.expense
  );

export const updateExpense = (id: string, input: ExpenseInput) =>
  request<{ expense: PersonalExpense }>(`/expenses/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  }).then((r) => r.expense);

export const deleteExpense = (id: string) =>
  request<{ deleted: boolean; id: string }>(`/expenses/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

// ============================================================================
// Budgets
// ============================================================================

export function listBudgets(
  params: { status?: "active" | "archived" | "all"; includeTrends?: boolean } = {}
): Promise<BudgetListResponse> {
  return request<BudgetListResponse>(
    `/budgets${toQuery({
      status: params.status,
      includeTrends: params.includeTrends ? "true" : undefined,
    })}`
  );
}

export const getBudget = (id: string) =>
  request<{ budget: PersonalBudget }>(`/budgets/${encodeURIComponent(id)}`).then((r) => r.budget);

export const createBudget = (input: BudgetInput) =>
  request<{ budget: PersonalBudget }>("/budgets", { method: "POST", body: input }).then(
    (r) => r.budget
  );

export const updateBudget = (id: string, input: BudgetInput) =>
  request<{ budget: PersonalBudget }>(`/budgets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  }).then((r) => r.budget);

export const deleteBudget = (id: string) =>
  request<{ deleted: boolean; id: string }>(`/budgets/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

// ============================================================================
// Calendar & activities
// ============================================================================

export function getCalendar(from: string, to: string): Promise<CalendarResponse> {
  return request<CalendarResponse>(`/calendar${toQuery({ from, to })}`);
}

export const createActivity = (input: ActivityInput) =>
  request<{ activity: PersonalActivity }>("/activities", { method: "POST", body: input }).then(
    (r) => r.activity
  );

export const updateActivity = (id: string, input: ActivityInput) =>
  request<{ activity: PersonalActivity }>(`/activities/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  }).then((r) => r.activity);

export const deleteActivity = (id: string) =>
  request<{ deleted: boolean; id: string }>(`/activities/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

// ============================================================================
// AI action proposals (approval workflow)
// ============================================================================

export const proposeAction = (input: {
  message: string;
  language?: "auto" | LanguageCode;
  timezone?: string;
}) => request<ProposeResponse>("/actions/propose", { method: "POST", body: input });

export const listProposals = (status: "pending" | "approved" | "cancelled" | "failed" | "all" = "pending") =>
  request<{ proposals: AssistantProposal[] }>(`/actions${toQuery({ status })}`).then(
    (r) => r.proposals
  );

export const approveProposal = (id: string, payload?: Record<string, unknown>) =>
  request<ApproveResponse>(`/actions/${encodeURIComponent(id)}/approve`, {
    method: "POST",
    body: payload ? { payload } : {},
  });

export const cancelProposal = (id: string) =>
  request<{ proposal: AssistantProposal }>(`/actions/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  }).then((r) => r.proposal);

// ============================================================================
// Personal documents → drafts
// ============================================================================

export const listPersonalDocuments = () =>
  request<{ documents: PersonalDocumentItem[] }>("/documents").then((r) => r.documents);

export const getDocumentSuggestion = (id: string) =>
  request<{ suggestion: DocumentSuggestion }>(
    `/documents/${encodeURIComponent(id)}/suggestion`
  ).then((r) => r.suggestion);

export const proposeFromDocument = (
  id: string,
  types: Array<"expense" | "reminder" | "task">,
  timezone?: string
) =>
  request<DocumentProposalResponse>(`/documents/${encodeURIComponent(id)}/proposals`, {
    method: "POST",
    body: { types, timezone },
  });

// ============================================================================
// Insights
// ============================================================================

export const getDailyInsight = (params: { date?: string; language?: LanguageCode } = {}) =>
  request<InsightResponse>(`/insights/daily${toQuery({ ...params })}`).then((r) => r.insight);

export const getWeeklyInsight = (params: { date?: string; language?: LanguageCode } = {}) =>
  request<InsightResponse>(`/insights/weekly${toQuery({ ...params })}`).then((r) => r.insight);

export const generateInsight = (input: {
  kind: "daily" | "weekly";
  date?: string;
  language?: LanguageCode;
}) => request<InsightGenerateResponse>("/insights/generate", { method: "POST", body: input });
