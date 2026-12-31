import { z } from "zod";
import { APP_CONFIG } from "@/config/app";

export const languageSchema = z.enum(["en", "fil", "taglish"]);
export const workspaceTypeSchema = z.enum(["personal", "business"]);

export const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export const signupSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
    email: z.string().trim().email("Please enter a valid email address."),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .max(128, "Password must be at most 128 characters.")
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
        message: "Password must include at least one letter and one number.",
      }),
    confirmPassword: z.string().optional(),
    acceptTerms: z.boolean().optional(),
    acceptPrivacy: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined || data.password === data.confirmPassword,
    {
      message: "Passwords do not match.",
      path: ["confirmPassword"],
    }
  );

export const supportedCurrencySchema = z.enum(["PHP", "USD", "SGD", "EUR", "GBP", "AUD"]);
export const themeSchema = z.enum(["light", "dark", "system"]);
export const businessCategorySchema = z.enum([
  "Retail",
  "Food and beverage",
  "Online selling",
  "Freelancing",
  "Beauty and wellness",
  "Professional services",
  "Education",
  "Other",
]);

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100).optional(),
  displayName: z.string().trim().min(1, "Display name is required.").max(80).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  countryCode: z.string().trim().length(2, "Country code must be 2 letters (e.g., PH).").optional(),
  language: languageSchema.optional(),
  currency: supportedCurrencySchema.optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
});

export const preferencesUpdateSchema = z.object({
  language: languageSchema.optional(),
  currency: supportedCurrencySchema.optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
  theme: themeSchema.optional(),
});

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(2, "Workspace name must be at least 2 characters.").max(100),
  type: workspaceTypeSchema.default("business"),
  businessCategory: businessCategorySchema.default("Other"),
  countryCode: z.string().trim().length(2).default("PH"),
  currency: supportedCurrencySchema.default("PHP"),
  description: z.string().trim().max(500).optional(),
  preferredLanguage: languageSchema.default("en"),
});

export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(2, "Workspace name must be at least 2 characters.").max(100).optional(),
  businessCategory: businessCategorySchema.optional(),
  countryCode: z.string().trim().length(2).optional(),
  currency: supportedCurrencySchema.optional(),
  description: z.string().trim().max(500).optional(),
  preferredLanguage: languageSchema.optional(),
});

export const activeWorkspaceUpdateSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required."),
});

export const onboardingUpdateSchema = z.object({
  step: z.number().int().min(1).max(8),
  completed: z.boolean().optional(),
  language: languageSchema.optional(),
  country: z.string().trim().min(2).max(80).optional(),
  countryCode: z.string().trim().length(2).optional(),
  currency: supportedCurrencySchema.optional(),
  workspaceChoice: z.enum(["personal", "business", "both"]).optional(),
  businessName: z.string().trim().max(100).optional(),
  businessCategory: businessCategorySchema.optional(),
  businessCountryCode: z.string().trim().length(2).optional(),
  businessCurrency: supportedCurrencySchema.optional(),
  businessDescription: z.string().trim().max(500).optional(),
});

export const taskCreateSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(1, "Task title is required.").max(160),
  description: z.string().trim().max(1000).optional(),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  status: z.enum(["todo", "in_progress", "done"]).default("todo"),
  dueDate: z.string().optional(),
});

export const reminderCreateSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(1, "Reminder title is required.").max(160),
  remindAt: z.string().min(1, "Reminder date/time is required."),
  notes: z.string().trim().max(500).optional(),
});

export const personalExpenseSchema = z.object({
  workspaceId: z.string().min(1),
  description: z.string().trim().min(1, "Description is required.").max(200),
  amount: z.coerce.number().positive("Amount must be greater than zero."),
  category: z.string().trim().min(1, "Category is required.").max(60),
  expenseDate: z.string().min(1, "Date is required."),
  notes: z.string().trim().max(500).optional(),
});

export const businessSaleSchema = z.object({
  workspaceId: z.string().min(1),
  description: z.string().trim().min(1, "Product or service description is required.").max(200),
  quantity: z.coerce.number().positive("Quantity must be greater than zero."),
  unitPrice: z.coerce.number().nonnegative("Unit price cannot be negative."),
  transactionDate: z.string().min(1, "Transaction date is required."),
  notes: z.string().trim().max(500).optional(),
});

export const businessExpenseSchema = z.object({
  workspaceId: z.string().min(1),
  description: z.string().trim().min(1, "Expense description is required.").max(200),
  amount: z.coerce.number().positive("Amount must be greater than zero."),
  category: z.string().trim().min(1, "Category is required.").max(60),
  transactionDate: z.string().min(1, "Date is required."),
  notes: z.string().trim().max(500).optional(),
});

export const productSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1, "Product name is required.").max(140),
  sku: z.string().trim().max(50).optional(),
  quantity: z.coerce.number().int().min(0, "Quantity cannot be negative."),
  unitPrice: z.coerce.number().nonnegative("Unit price cannot be negative."),
  lowStockThreshold: z.coerce.number().int().min(0, "Threshold cannot be negative."),
});

export const customerSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1, "Customer name is required.").max(140),
  contact: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const aiChatRequestSchema = z.object({
  workspaceId: z.string().min(1, "Workspace ID is required."),
  workspaceType: workspaceTypeSchema,
  language: languageSchema.default("en"),
  message: z
    .string()
    .trim()
    .min(1, "Please enter a message.")
    .max(2000, "Message must be under 2,000 characters."),
});

export const documentUploadMetaSchema = z.object({
  workspaceId: z.string().min(1),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(APP_CONFIG.allowedUploadMimeTypes, {
    errorMap: () => ({ message: "Only PDF, JPG, JPEG, and PNG files are supported." }),
  }),
  sizeBytes: z
    .number()
    .positive("File must not be empty.")
    .max(APP_CONFIG.maxUploadBytes, "File exceeds the 10 MB upload limit."),
  category: z.enum(["receipt", "invoice", "personal_note", "business_record", "other"]),
});
