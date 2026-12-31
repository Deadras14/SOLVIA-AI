// Server-side validation for the Phase 5 Business Management API.
// All money inputs are integer minor units (centavos); totals are always
// recalculated on the server. Client-supplied workspace/user ids are stripped
// by using .strip() (default) and explicit field lists.

import { z } from "zod";
import {
  BUSINESS_CUSTOMER_TYPES,
  BUSINESS_EXPENSE_CATEGORY_IDS,
  BUSINESS_INCOME_CATEGORY_IDS,
  BUSINESS_ITEM_TYPES,
  BUSINESS_PAYABLE_STATUSES,
  BUSINESS_PAYMENT_METHODS,
  BUSINESS_REPORT_TYPES,
  MAX_BUSINESS_AMOUNT_MINOR,
  MAX_ITEM_QUANTITY,
  MAX_TRANSACTION_ITEMS,
} from "@/lib/business/constants";
import { isValidDateString } from "@/lib/personal/timezone";

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .refine((v) => isValidDateString(v), "Invalid calendar date.");

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max, `Must be ${max} characters or fewer.`).nullable().optional()
  );

const minorAmount = (opts: { min?: number; max?: number } = {}) =>
  z
    .number({ invalid_type_error: "Amount must be a number in minor units." })
    .int("Amount must be an integer (minor units / centavos).")
    .min(opts.min ?? 0, "Amount cannot be negative.")
    .max(opts.max ?? MAX_BUSINESS_AMOUNT_MINOR, "Amount exceeds the supported limit.");

const idString = z.string().trim().min(1).max(80);

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export const customerCreateSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required.").max(120),
  phone: optionalText(40),
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z
      .string()
      .trim()
      .max(160)
      .email("Enter a valid email address or leave it blank.")
      .nullable()
      .optional()
  ),
  address: optionalText(300),
  customerType: z.enum(BUSINESS_CUSTOMER_TYPES).default("individual"),
  notes: optionalText(1000),
});

export const customerUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    phone: optionalText(40),
    email: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z.string().trim().max(160).email("Enter a valid email address or leave it blank.").nullable().optional()
    ),
    address: optionalText(300),
    customerType: z.enum(BUSINESS_CUSTOMER_TYPES).optional(),
    notes: optionalText(1000),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

// ---------------------------------------------------------------------------
// Products & services
// ---------------------------------------------------------------------------
export const productCreateSchema = z.object({
  name: z.string().trim().min(1, "Product name is required.").max(120),
  description: optionalText(2000),
  sku: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(40, "SKU must be 40 characters or fewer.").nullable().optional()
  ),
  category: z.string().trim().min(1).max(60).default("General"),
  sellingPriceMinor: minorAmount({ min: 0 }),
  imageKey: optionalText(300),
});

export const productUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: optionalText(2000),
    sku: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z.string().trim().max(40).nullable().optional()
    ),
    category: z.string().trim().min(1).max(60).optional(),
    sellingPriceMinor: minorAmount({ min: 0 }).optional(),
    imageKey: optionalText(300),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

export const serviceCreateSchema = z.object({
  name: z.string().trim().min(1, "Service name is required.").max(120),
  description: optionalText(2000),
  category: z.string().trim().min(1).max(60).default("General"),
  priceMinor: minorAmount({ min: 0 }),
  estimatedDurationMinutes: z
    .preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.number().int("Duration must be whole minutes.").min(0).max(1440).nullable()
    )
    .nullable()
    .optional(),
});

export const serviceUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: optionalText(2000),
    category: z.string().trim().min(1).max(60).optional(),
    priceMinor: minorAmount({ min: 0 }).optional(),
    estimatedDurationMinutes: z
      .preprocess(
        (v) => (v === "" || v === undefined ? null : v),
        z.number().int().min(0).max(1440).nullable()
      )
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------
export const transactionItemSchema = z.object({
  itemType: z.enum(BUSINESS_ITEM_TYPES).default("custom"),
  itemReferenceId: idString.nullable().optional(),
  itemName: optionalText(160),
  quantity: z
    .number({ invalid_type_error: "Quantity is required." })
    .int("Quantity must be a whole number.")
    .min(1, "Quantity must be at least 1.")
    .max(MAX_ITEM_QUANTITY, "Quantity is too large."),
  unitPriceMinor: minorAmount({ min: 0 }),
  discountMinor: minorAmount({ min: 0 }).default(0),
});

export const transactionCreateSchema = z.object({
  customerId: idString.nullable().optional(),
  transactionDate: isoDate,
  items: z
    .array(transactionItemSchema)
    .min(1, "Add at least one product, service, or item.")
    .max(MAX_TRANSACTION_ITEMS, "Too many line items."),
  discountMinor: minorAmount({ min: 0 }).default(0),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).default("cash"),
  paymentStatus: z.enum(BUSINESS_PAYABLE_STATUSES).default("paid"),
  amountPaidMinor: minorAmount({ min: 0 }).optional(),
  notes: optionalText(2000),
});

export const transactionUpdateSchema = z
  .object({
    customerId: idString.nullable().optional(),
    transactionDate: isoDate.optional(),
    items: z.array(transactionItemSchema).min(1).max(MAX_TRANSACTION_ITEMS).optional(),
    discountMinor: minorAmount({ min: 0 }).optional(),
    paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
    paymentStatus: z.enum(BUSINESS_PAYABLE_STATUSES).optional(),
    amountPaidMinor: minorAmount({ min: 0 }).optional(),
    notes: optionalText(2000),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

export const refundCreateSchema = z.object({
  amountMinor: minorAmount({ min: 1, max: MAX_BUSINESS_AMOUNT_MINOR }),
  reason: optionalText(300),
  refundDate: isoDate,
});

// ---------------------------------------------------------------------------
// Income & expenses
// ---------------------------------------------------------------------------
export const incomeCreateSchema = z.object({
  description: z.string().trim().min(1, "Description is required.").max(200),
  category: z.enum(BUSINESS_INCOME_CATEGORY_IDS).default("other_business_income"),
  amountMinor: minorAmount({ min: 1 }),
  receivedDate: isoDate,
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).default("cash"),
  customerId: idString.nullable().optional(),
  notes: optionalText(1000),
});

export const incomeUpdateSchema = z
  .object({
    description: z.string().trim().min(1).max(200).optional(),
    category: z.enum(BUSINESS_INCOME_CATEGORY_IDS).optional(),
    amountMinor: minorAmount({ min: 1 }).optional(),
    receivedDate: isoDate.optional(),
    paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
    customerId: idString.nullable().optional(),
    notes: optionalText(1000),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

export const expenseCreateSchema = z.object({
  title: z.string().trim().min(1, "Expense title is required.").max(160),
  category: z.enum(BUSINESS_EXPENSE_CATEGORY_IDS).default("other"),
  amountMinor: minorAmount({ min: 1 }),
  expenseDate: isoDate,
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).default("cash"),
  vendorName: optionalText(160),
  documentId: idString.nullable().optional(),
  notes: optionalText(1000),
});

// Optional corrections made by the user while reviewing a document extraction
// before an expense draft proposal is created. Missing fields fall back to the
// extracted values on the server.
export const documentProposalOverridesSchema = z.object({
  title: z.string().trim().min(1, "Expense title is required.").max(160).optional(),
  category: z.enum(BUSINESS_EXPENSE_CATEGORY_IDS).optional(),
  amountMinor: minorAmount({ min: 1 }).optional(),
  expenseDate: isoDate.optional(),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
  vendorName: optionalText(160),
  notes: optionalText(1000),
});

export const expenseUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    category: z.enum(BUSINESS_EXPENSE_CATEGORY_IDS).optional(),
    amountMinor: minorAmount({ min: 1 }).optional(),
    expenseDate: isoDate.optional(),
    paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
    vendorName: optionalText(160),
    documentId: idString.nullable().optional(),
    notes: optionalText(1000),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

// ---------------------------------------------------------------------------
// Reports, AI assistant, proposals, documents
// ---------------------------------------------------------------------------
export const reportQuerySchema = z.object({
  type: z.enum(BUSINESS_REPORT_TYPES).default("profit_loss"),
  preset: z.string().trim().max(20).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  customerId: idString.optional(),
  itemType: z.enum(BUSINESS_ITEM_TYPES).optional(),
  itemId: idString.optional(),
  status: z.enum(["paid", "partially_paid", "unpaid", "refunded"]).optional(),
  paymentMethod: z.enum(BUSINESS_PAYMENT_METHODS).optional(),
  timezone: z.string().trim().max(80).optional(),
});

export const assistantAskSchema = z.object({
  question: z.string().trim().min(2, "Ask a question about your business records.").max(1000),
  language: z.enum(["auto", "en", "fil", "taglish"]).default("auto"),
  preset: z.string().trim().max(20).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  timezone: z.string().trim().max(80).optional(),
});

export const actionProposeSchema = z.object({
  message: z.string().trim().min(2, "Describe the action you want to draft.").max(1000),
  language: z.enum(["auto", "en", "fil", "taglish"]).default("auto"),
  timezone: z.string().trim().max(80).optional(),
});

export const businessDocumentProposalSchema = z.object({
  types: z.array(z.literal("expense")).min(1).max(1).default(["expense"]),
});

export const settingsUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    businessCategory: z.string().trim().min(1).max(80).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes were provided." });

export type CustomerCreateInput = z.infer<typeof customerCreateSchema>;
export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ServiceCreateInput = z.infer<typeof serviceCreateSchema>;
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>;
export type TransactionItemInput = z.infer<typeof transactionItemSchema>;
export type RefundCreateInput = z.infer<typeof refundCreateSchema>;
export type IncomeCreateInput = z.infer<typeof incomeCreateSchema>;
export type ExpenseCreateInput = z.infer<typeof expenseCreateSchema>;
