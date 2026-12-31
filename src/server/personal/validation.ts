import { z } from "zod";
import {
  ACTIVITY_CATEGORIES,
  PAYMENT_METHODS,
  PERSONAL_CATEGORIES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type RepeatRule,
} from "@/lib/personal/constants";
import { parseAmountToMinor } from "@/lib/personal/money";
import { repeatRuleSchema } from "@/lib/personal/recurrence";
import {
  isValidDateString,
  isValidMonthString,
  isValidTimeString,
  isValidTimeZone,
} from "@/lib/personal/timezone";

const currencySchema = z.enum(["PHP", "USD", "SGD", "EUR", "GBP", "AUD"]).default("PHP");
const languageSchema = z.enum(["en", "fil", "taglish"]);

export const isoDateTimeSchema = z
  .string()
  .trim()
  .min(10)
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), "Must be a valid ISO-8601 date-time.");

export const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((v) => isValidTimeZone(v), "Must be a valid IANA timezone (e.g. Asia/Manila).");

export const dateStringSchema = z
  .string()
  .trim()
  .refine((v) => isValidDateString(v), "Must be a valid date in YYYY-MM-DD format.");

export const monthStringSchema = z
  .string()
  .trim()
  .refine((v) => isValidMonthString(v), "Must be a valid month in YYYY-MM format.");

const localDateTimeSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/, "Must be YYYY-MM-DDTHH:mm.");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters.`)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));

// =============================================================================
// Personal Tasks
// =============================================================================
export const taskFieldsSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(160, "Title is too long."),
  description: optionalText(2000),
  category: z.enum(TASK_CATEGORIES).default("Other"),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  status: z.enum(TASK_STATUSES).default("pending"),
  dueAt: isoDateTimeSchema.optional().nullable(),
});

export const taskCreateSchema = taskFieldsSchema;

export const taskUpdateSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required.").max(160).optional(),
    description: optionalText(2000),
    category: z.enum(TASK_CATEGORIES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    dueAt: isoDateTimeSchema.optional().nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const taskListQuerySchema = z.object({
  view: z.enum(["all", "today", "upcoming", "completed"]).default("all"),
  q: z.string().trim().max(120).optional(),
  status: z.enum([...TASK_STATUSES, "open"]).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  category: z.enum(TASK_CATEGORIES).optional(),
  sort: z
    .enum(["due_asc", "due_desc", "created_desc", "created_asc", "priority_desc", "title_asc"])
    .default("due_asc"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  date: dateStringSchema.optional(),
});

// =============================================================================
// Personal Reminders
// =============================================================================
const reminderFields = {
  title: z.string().trim().min(1, "Title is required.").max(160, "Title is too long."),
  description: optionalText(1000),
  timezone: timeZoneSchema.optional(),
  repeatRule: repeatRuleSchema.optional(),
  documentId: z.string().trim().min(1).max(80).optional().nullable(),
};

export const reminderCreateSchema = z
  .object({
    ...reminderFields,
    remindAt: isoDateTimeSchema.optional(),
    remindAtLocal: localDateTimeSchema.optional(),
  })
  .refine((v) => Boolean(v.remindAt || v.remindAtLocal), {
    message: "A reminder date/time is required (remindAt or remindAtLocal).",
    path: ["remindAt"],
  });

export const reminderUpdateSchema = z
  .object({
    title: reminderFields.title.optional(),
    description: reminderFields.description,
    timezone: reminderFields.timezone,
    repeatRule: repeatRuleSchema.optional(),
    documentId: reminderFields.documentId,
    remindAt: isoDateTimeSchema.optional(),
    remindAtLocal: localDateTimeSchema.optional(),
    status: z.enum(["scheduled", "completed", "paused"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const reminderListQuerySchema = z.object({
  view: z.enum(["upcoming", "all", "completed"]).default("upcoming"),
  q: z.string().trim().max(120).optional(),
  from: isoDateTimeSchema.optional(),
  to: isoDateTimeSchema.optional(),
});

export const reminderPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    browserEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one preference.");

// =============================================================================
// Personal Expenses (money is validated as integer minor units)
// =============================================================================
export const expenseFieldsSchema = z.object({
  description: z.string().trim().min(1, "Description is required.").max(200),
  amountMinor: z.number().int("Amount must be integer minor units (centavos).").positive("Amount must be greater than zero.").max(99_999_999_999).optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  currency: currencySchema,
  category: z.enum(PERSONAL_CATEGORIES),
  paymentMethod: z.enum(PAYMENT_METHODS).default("other"),
  transactionDate: dateStringSchema,
  documentId: z.string().trim().min(1).max(80).optional().nullable(),
  notes: optionalText(1000),
});

export const expenseCreateSchema = expenseFieldsSchema
  .refine((v) => v.amountMinor !== undefined || v.amount !== undefined, {
    message: "Amount is required.",
    path: ["amountMinor"],
  })
  .refine(
    (v) => {
      if (v.amountMinor !== undefined) return true;
      return parseAmountToMinor(v.amount as string | number) !== null;
    },
    { message: "Amount must be a positive value with at most 2 decimal places.", path: ["amount"] }
  );

export const expenseUpdateSchema = z
  .object({
    description: z.string().trim().min(1, "Description is required.").max(200).optional(),
    amountMinor: z.number().int("Amount must be integer minor units (centavos).").positive("Amount must be greater than zero.").max(99_999_999_999).optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    currency: currencySchema.optional(),
    category: z.enum(PERSONAL_CATEGORIES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    transactionDate: dateStringSchema.optional(),
    documentId: z.string().trim().min(1).max(80).optional().nullable(),
    notes: optionalText(1000),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.")
  .refine(
    (v) => {
      if (v.amountMinor !== undefined) return true;
      if (v.amount === undefined) return true;
      return parseAmountToMinor(v.amount as string | number) !== null;
    },
    { message: "Amount must be a positive value with at most 2 decimal places.", path: ["amount"] }
  );

export const expenseListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(PERSONAL_CATEGORIES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  month: monthStringSchema.optional(),
  sort: z.enum(["date_desc", "date_asc", "amount_desc", "amount_asc"]).default("date_desc"),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});

// =============================================================================
// Budgets
// =============================================================================
export const budgetCategorySchema = z.object({
  category: z.enum(PERSONAL_CATEGORIES),
  limitMinor: z.number().int("Category limit must be integer minor units.").min(0).max(99_999_999_999),
});

const budgetBaseSchema = z.object({
  name: z.string().trim().min(1, "Budget name is required.").max(80),
  periodStart: dateStringSchema,
  periodEnd: dateStringSchema,
  totalLimitMinor: z
    .number()
    .int("Total limit must be integer minor units (centavos).")
    .positive("Total limit must be greater than zero.")
    .max(99_999_999_999),
  currency: currencySchema,
  categories: z.array(budgetCategorySchema).max(20).default([]),
});

function refineBudget<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .refine((v: { periodStart: string; periodEnd: string }) => v.periodEnd >= v.periodStart, {
      message: "Period end must be on or after period start.",
      path: ["periodEnd"],
    })
    .refine(
      (v: { categories: Array<{ category: string }> }) =>
        new Set(v.categories.map((c) => c.category)).size === v.categories.length,
      { message: "Each category can only appear once.", path: ["categories"] }
    )
    .refine(
      (v: { categories: Array<{ limitMinor: number }>; totalLimitMinor: number }) =>
        v.categories.reduce((s, c) => s + c.limitMinor, 0) <= v.totalLimitMinor,
      {
        message: "Category limits cannot add up to more than the total budget.",
        path: ["categories"],
      }
    );
}

export const budgetCreateSchema = refineBudget(budgetBaseSchema);

export const budgetUpdateSchema = z
  .object({
    name: z.string().trim().min(1, "Budget name is required.").max(80).optional(),
    periodStart: dateStringSchema.optional(),
    periodEnd: dateStringSchema.optional(),
    totalLimitMinor: z.number().int().positive().max(99_999_999_999).optional(),
    currency: currencySchema.optional(),
    status: z.enum(["active", "archived"]).optional(),
    categories: z.array(budgetCategorySchema).max(20).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const budgetListQuerySchema = z.object({
  status: z.enum(["active", "archived", "all"]).default("all"),
});

// =============================================================================
// Calendar Activities
// =============================================================================
export const activityCreateSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required.").max(160),
    description: optionalText(1000),
    category: z.enum(ACTIVITY_CATEGORIES).default("Personal"),
    location: optionalText(200),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional().nullable(),
    startsAtLocal: localDateTimeSchema.optional(),
    endsAtLocal: localDateTimeSchema.optional().nullable(),
    timezone: timeZoneSchema.optional(),
    allDay: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.startsAt || v.startsAtLocal), {
    message: "A start date/time is required.",
    path: ["startsAt"],
  });

export const activityUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: optionalText(1000),
    category: z.enum(ACTIVITY_CATEGORIES).optional(),
    location: optionalText(200),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional().nullable(),
    startsAtLocal: localDateTimeSchema.optional(),
    endsAtLocal: localDateTimeSchema.optional().nullable(),
    timezone: timeZoneSchema.optional(),
    allDay: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field to update.");

export const calendarQuerySchema = z.object({
  from: dateStringSchema,
  to: dateStringSchema,
});

// =============================================================================
// AI Action Proposals & Tool Payloads
// =============================================================================
export const proposalCreateSchema = z.object({
  message: z.string().trim().min(1, "Please enter a request.").max(500, "Request is too long."),
  language: z.enum(["auto", "en", "fil", "taglish"]).default("auto"),
  timezone: timeZoneSchema.optional(),
});

export const proposalApproveSchema = z.object({
  payload: z.record(z.string(), z.unknown()).optional(),
});

export const proposalListQuerySchema = z.object({
  status: z.enum(["pending", "approved", "cancelled", "failed", "all"]).default("pending"),
});

export const documentProposalSchema = z.object({
  types: z.array(z.enum(["expense", "reminder", "task"])).min(1).max(3),
  timezone: timeZoneSchema.optional(),
});

export const toolTaskPayloadSchema = taskFieldsSchema;
export const toolExpensePayloadSchema = expenseFieldsSchema
  .extend({
    amountMinor: z.number().int().positive().max(99_999_999_999),
  })
  .refine((v) => v.amountMinor !== undefined, "amountMinor is required.");
export const toolReminderPayloadSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: optionalText(1000),
  remindAt: isoDateTimeSchema,
  timezone: timeZoneSchema,
  repeatRule: repeatRuleSchema.optional(),
  documentId: z.string().trim().min(1).max(80).optional().nullable(),
});

export type ToolTaskPayload = z.infer<typeof toolTaskPayloadSchema>;
export type ToolExpensePayload = z.infer<typeof toolExpensePayloadSchema>;
export type ToolReminderPayload = z.infer<typeof toolReminderPayloadSchema>;

// =============================================================================
// Insights
// =============================================================================
export const insightQuerySchema = z.object({
  date: dateStringSchema.optional(),
  language: languageSchema.optional(),
  workspaceId: z.string().optional(),
});

export const insightGenerateSchema = z.object({
  kind: z.enum(["daily", "weekly"]),
  date: dateStringSchema.optional(),
  language: languageSchema.optional(),
});

export function resolveExpenseAmountMinor(input: {
  amountMinor?: number;
  amount?: string | number;
}): number | null {
  if (typeof input.amountMinor === "number" && Number.isInteger(input.amountMinor)) {
    return input.amountMinor > 0 ? input.amountMinor : null;
  }
  if (input.amount !== undefined) {
    return parseAmountToMinor(input.amount);
  }
  return null;
}

export function isValidReminderLocal(local: string): boolean {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(local);
  return !!m && isValidDateString(m[1]) && isValidTimeString(m[2]);
}

export function defaultRepeatRule(): RepeatRule {
  return { frequency: "none" };
}
