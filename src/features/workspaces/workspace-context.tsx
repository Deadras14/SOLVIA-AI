"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type {
  AIUsageSummary,
  AuditLogEntry,
  BusinessTransaction,
  ChatMessage,
  CustomerRecord,
  DocumentItem,
  LanguageCode,
  PersonalExpense,
  ProductItem,
  ProposedAIAction,
  ReminderItem,
  SubscriptionRecord,
  SubscriptionTier,
  TaskItem,
  UserProfile,
  Workspace,
  WorkspaceType,
} from "@/types/domain";
import {
  DEMO_AI_USAGE,
  DEMO_AUDIT_LOGS,
  DEMO_BUSINESS_TRANSACTIONS,
  DEMO_CUSTOMERS,
  DEMO_DOCUMENTS,
  DEMO_MESSAGES,
  DEMO_PERSONAL_EXPENSES,
  DEMO_PERSONAL_WORKSPACE_ID,
  DEMO_PRODUCTS,
  DEMO_REMINDERS,
  DEMO_SUBSCRIPTION,
  DEMO_TASKS,
  DEMO_USER,
  DEMO_WORKSPACES,
} from "./demo-data";
import { PLAN_DEFINITIONS } from "@/config/app";

const STORAGE_KEY = "solvia_phase0_demo_state_v1";

interface SolviaState {
  isAuthenticated: boolean;
  user: UserProfile;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  tasks: TaskItem[];
  reminders: ReminderItem[];
  personalExpenses: PersonalExpense[];
  businessTransactions: BusinessTransaction[];
  products: ProductItem[];
  customers: CustomerRecord[];
  documents: DocumentItem[];
  messages: ChatMessage[];
  aiUsage: AIUsageSummary;
  subscription: SubscriptionRecord;
  auditLogs: AuditLogEntry[];
}

const DEFAULT_STATE: SolviaState = {
  isAuthenticated: true, // Demo mode allows immediate testing of /app; sign-out sets false
  user: DEMO_USER,
  workspaces: DEMO_WORKSPACES,
  activeWorkspaceId: DEMO_PERSONAL_WORKSPACE_ID,
  tasks: DEMO_TASKS,
  reminders: DEMO_REMINDERS,
  personalExpenses: DEMO_PERSONAL_EXPENSES,
  businessTransactions: DEMO_BUSINESS_TRANSACTIONS,
  products: DEMO_PRODUCTS,
  customers: DEMO_CUSTOMERS,
  documents: DEMO_DOCUMENTS,
  messages: DEMO_MESSAGES,
  aiUsage: DEMO_AI_USAGE,
  subscription: DEMO_SUBSCRIPTION,
  auditLogs: DEMO_AUDIT_LOGS,
};

interface WorkspaceContextValue {
  state: SolviaState;
  activeWorkspace: Workspace;
  personalWorkspace: Workspace | undefined;
  businessWorkspace: Workspace | undefined;
  isDemoMode: boolean;
  hydrated: boolean;
  // Auth & Profile
  signInDemo: (email: string, fullName?: string) => void;
  signOutDemo: () => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  completeOnboarding: (payload: {
    preferredLanguage: LanguageCode;
    country: string;
    workspaceChoice: "personal" | "business" | "both";
    businessName?: string;
    businessType?: string;
    businessCurrency?: string;
    businessLanguage?: LanguageCode;
  }) => void;
  // Workspace management
  switchWorkspace: (workspaceId: string) => void;
  switchWorkspaceByType: (type: WorkspaceType) => void;
  addWorkspace: (input: {
    name: string;
    type: WorkspaceType;
    businessType?: string;
    currency: string;
    preferredLanguage: LanguageCode;
  }) => Workspace;
  // Tasks
  addTask: (input: Omit<TaskItem, "id" | "createdAt" | "updatedAt">) => void;
  updateTask: (id: string, patch: Partial<TaskItem>) => void;
  deleteTask: (id: string) => void;
  // Reminders
  addReminder: (input: Omit<ReminderItem, "id">) => void;
  toggleReminder: (id: string) => void;
  deleteReminder: (id: string) => void;
  // Personal Expenses
  addPersonalExpense: (input: Omit<PersonalExpense, "id" | "createdAt">) => void;
  deletePersonalExpense: (id: string) => void;
  // Business Transactions
  addBusinessTransaction: (
    input: Omit<BusinessTransaction, "id" | "createdAt">
  ) => void;
  deleteBusinessTransaction: (id: string) => void;
  // Products / Inventory
  addProduct: (input: Omit<ProductItem, "id" | "updatedAt">) => void;
  updateProduct: (id: string, patch: Partial<ProductItem>) => void;
  deleteProduct: (id: string) => void;
  // Customers
  addCustomer: (input: Omit<CustomerRecord, "id" | "createdAt">) => void;
  deleteCustomer: (id: string) => void;
  // Documents
  addDocument: (input: Omit<DocumentItem, "id" | "uploadedAt">) => void;
  deleteDocument: (id: string) => void;
  // AI Chat & Confirmation flow
  appendMessage: (msg: Omit<ChatMessage, "id" | "createdAt">) => string;
  confirmProposedAction: (messageId: string, editedAction?: ProposedAIAction) => void;
  cancelProposedAction: (messageId: string) => void;
  recordClientUsage: (inputTokens: number, outputTokens: number, costUsd: number) => void;
  // Subscription & Privacy
  setDemoPlanPreview: (tier: SubscriptionTier) => void;
  logAudit: (action: string, summary: string, workspaceId?: string) => void;
  resetDemoData: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SolviaState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<SolviaState>;
        setState((prev) => ({
          ...prev,
          ...parsed,
          workspaces:
            parsed.workspaces && parsed.workspaces.length > 0
              ? parsed.workspaces
              : prev.workspaces,
        }));
      }
    } catch {
      // Fall back safely to default state
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in private browsing
    }
  }, [state, hydrated]);

  const activeWorkspace = useMemo(() => {
    return (
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) ||
      state.workspaces[0]
    );
  }, [state.workspaces, state.activeWorkspaceId]);

  const personalWorkspace = useMemo(
    () => state.workspaces.find((w) => w.type === "personal"),
    [state.workspaces]
  );

  const businessWorkspace = useMemo(
    () => state.workspaces.find((w) => w.type === "business"),
    [state.workspaces]
  );

  const appendAudit = (
    prev: SolviaState,
    action: string,
    summary: string,
    workspaceId?: string
  ): AuditLogEntry[] => [
    {
      id: makeId("aud"),
      workspaceId: workspaceId ?? prev.activeWorkspaceId,
      action,
      summary,
      createdAt: new Date().toISOString(),
    },
    ...prev.auditLogs.slice(0, 49),
  ];

  const value: WorkspaceContextValue = {
    state,
    activeWorkspace,
    personalWorkspace,
    businessWorkspace,
    isDemoMode: true,
    hydrated,

    signInDemo(email, fullName) {
      setState((prev) => ({
        ...prev,
        isAuthenticated: true,
        user: {
          ...prev.user,
          email: email.trim() || prev.user.email,
          fullName: fullName?.trim() || prev.user.fullName,
        },
        auditLogs: appendAudit(prev, "auth.demo_sign_in", `Signed in (Demo Mode) as ${email}`),
      }));
    },

    signOutDemo() {
      setState((prev) => ({
        ...prev,
        isAuthenticated: false,
        auditLogs: appendAudit(prev, "auth.demo_sign_out", "Signed out of Demo Mode session"),
      }));
    },

    updateProfile(patch) {
      setState((prev) => ({
        ...prev,
        user: { ...prev.user, ...patch },
        auditLogs: appendAudit(prev, "profile.updated", "Updated user profile preferences"),
      }));
    },

    completeOnboarding(payload) {
      setState((prev) => {
        const nextWorkspaces = [...prev.workspaces];
        const hasPersonal = nextWorkspaces.some((w) => w.type === "personal");
        const hasBusiness = nextWorkspaces.some((w) => w.type === "business");

        if ((payload.workspaceChoice === "personal" || payload.workspaceChoice === "both") && !hasPersonal) {
          nextWorkspaces.unshift({
            id: makeId("ws_personal"),
            name: "Personal Desk",
            type: "personal",
            currency: "PHP",
            preferredLanguage: payload.preferredLanguage,
            createdAt: new Date().toISOString(),
          });
        }

        if (payload.workspaceChoice === "business" || payload.workspaceChoice === "both") {
          const existingBizIndex = nextWorkspaces.findIndex((w) => w.type === "business");
          if (existingBizIndex >= 0) {
            nextWorkspaces[existingBizIndex] = {
              ...nextWorkspaces[existingBizIndex],
              name: payload.businessName?.trim() || nextWorkspaces[existingBizIndex].name,
              businessType:
                payload.businessType?.trim() || nextWorkspaces[existingBizIndex].businessType,
              currency: payload.businessCurrency || "PHP",
              preferredLanguage: payload.businessLanguage || payload.preferredLanguage,
            };
          } else if (!hasBusiness) {
            nextWorkspaces.push({
              id: makeId("ws_business"),
              name: payload.businessName?.trim() || "My Business Desk",
              type: "business",
              businessType: payload.businessType?.trim() || "Small Business",
              currency: payload.businessCurrency || "PHP",
              preferredLanguage: payload.businessLanguage || payload.preferredLanguage,
              createdAt: new Date().toISOString(),
            });
          }
        }

        const targetWorkspace =
          payload.workspaceChoice === "business"
            ? nextWorkspaces.find((w) => w.type === "business") || nextWorkspaces[0]
            : nextWorkspaces.find((w) => w.type === "personal") || nextWorkspaces[0];

        return {
          ...prev,
          isAuthenticated: true,
          user: {
            ...prev.user,
            preferredLanguage: payload.preferredLanguage,
            country: payload.country || "Philippines",
            onboardingCompleted: true,
          },
          workspaces: nextWorkspaces,
          activeWorkspaceId: targetWorkspace.id,
          auditLogs: appendAudit(
            prev,
            "onboarding.completed",
            `Completed onboarding (${payload.workspaceChoice}, ${payload.preferredLanguage})`
          ),
        };
      });
    },

    switchWorkspace(workspaceId) {
      setState((prev) => {
        if (!prev.workspaces.some((w) => w.id === workspaceId)) return prev;
        return {
          ...prev,
          activeWorkspaceId: workspaceId,
          auditLogs: appendAudit(prev, "workspace.switched", `Switched active workspace`, workspaceId),
        };
      });
    },

    switchWorkspaceByType(type) {
      setState((prev) => {
        const match = prev.workspaces.find((w) => w.type === type);
        if (!match) return prev;
        return { ...prev, activeWorkspaceId: match.id };
      });
    },

    addWorkspace(input) {
      const created: Workspace = {
        ...input,
        id: makeId(`ws_${input.type}`),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        workspaces: [...prev.workspaces, created],
        activeWorkspaceId: created.id,
        auditLogs: appendAudit(
          prev,
          "workspace.created",
          `Created ${input.type} workspace "${input.name}"`,
          created.id
        ),
      }));
      return created;
    },

    addTask(input) {
      const now = new Date().toISOString();
      const created: TaskItem = { ...input, id: makeId("task"), createdAt: now, updatedAt: now };
      setState((prev) => ({
        ...prev,
        tasks: [created, ...prev.tasks],
        auditLogs: appendAudit(prev, "task.created", `Created task "${input.title}"`, input.workspaceId),
      }));
    },

    updateTask(id, patch) {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t
        ),
      }));
    },

    deleteTask(id) {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== id),
      }));
    },

    addReminder(input) {
      const created: ReminderItem = { ...input, id: makeId("rem") };
      setState((prev) => ({
        ...prev,
        reminders: [created, ...prev.reminders],
        auditLogs: appendAudit(
          prev,
          "reminder.created",
          `Added reminder "${input.title}"`,
          input.workspaceId
        ),
      }));
    },

    toggleReminder(id) {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) =>
          r.id === id ? { ...r, completed: !r.completed } : r
        ),
      }));
    },

    deleteReminder(id) {
      setState((prev) => ({
        ...prev,
        reminders: prev.reminders.filter((r) => r.id !== id),
      }));
    },

    addPersonalExpense(input) {
      const created: PersonalExpense = {
        ...input,
        id: makeId("pexp"),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        personalExpenses: [created, ...prev.personalExpenses],
        auditLogs: appendAudit(
          prev,
          "personal_expense.created",
          `Recorded personal expense "${input.description}"`,
          input.workspaceId
        ),
      }));
    },

    deletePersonalExpense(id) {
      setState((prev) => ({
        ...prev,
        personalExpenses: prev.personalExpenses.filter((e) => e.id !== id),
      }));
    },

    addBusinessTransaction(input) {
      const created: BusinessTransaction = {
        ...input,
        id: makeId("btx"),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        businessTransactions: [created, ...prev.businessTransactions],
        auditLogs: appendAudit(
          prev,
          `business_${input.type}.created`,
          `Recorded business ${input.type}: "${input.description}"`,
          input.workspaceId
        ),
      }));
    },

    deleteBusinessTransaction(id) {
      setState((prev) => ({
        ...prev,
        businessTransactions: prev.businessTransactions.filter((t) => t.id !== id),
      }));
    },

    addProduct(input) {
      const created: ProductItem = {
        ...input,
        id: makeId("prod"),
        updatedAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        products: [created, ...prev.products],
        auditLogs: appendAudit(
          prev,
          "inventory.product_added",
          `Added inventory item "${input.name}"`,
          input.workspaceId
        ),
      }));
    },

    updateProduct(id, patch) {
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p
        ),
      }));
    },

    deleteProduct(id) {
      setState((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
      }));
    },

    addCustomer(input) {
      const created: CustomerRecord = {
        ...input,
        id: makeId("cust"),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        customers: [created, ...prev.customers],
        auditLogs: appendAudit(
          prev,
          "customer.created",
          `Added customer record "${input.name}"`,
          input.workspaceId
        ),
      }));
    },

    deleteCustomer(id) {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.filter((c) => c.id !== id),
      }));
    },

    addDocument(input) {
      const created: DocumentItem = {
        ...input,
        id: makeId("doc"),
        uploadedAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        documents: [created, ...prev.documents],
        auditLogs: appendAudit(
          prev,
          "document.uploaded",
          `Uploaded "${input.fileName}"`,
          input.workspaceId
        ),
      }));
    },

    deleteDocument(id) {
      setState((prev) => ({
        ...prev,
        documents: prev.documents.filter((d) => d.id !== id),
        auditLogs: appendAudit(prev, "document.deleted", `Deleted document ${id}`),
      }));
    },

    appendMessage(msg) {
      const id = makeId("msg");
      const created: ChatMessage = {
        ...msg,
        id,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        messages: [...prev.messages, created],
      }));
      return id;
    },

    confirmProposedAction(messageId, editedAction) {
      setState((prev) => {
        const targetMsg = prev.messages.find((m) => m.id === messageId);
        const action = editedAction ?? targetMsg?.proposedAction;
        if (!targetMsg || !action || targetMsg.actionStatus === "confirmed") {
          return prev;
        }

        const now = new Date().toISOString();
        const next: SolviaState = {
          ...prev,
          messages: prev.messages.map((m) =>
            m.id === messageId
              ? { ...m, proposedAction: action, actionStatus: "confirmed" as const }
              : m
          ),
        };

        if (action.kind === "create_business_sale") {
          next.businessTransactions = [
            {
              id: makeId("btx"),
              workspaceId: targetMsg.workspaceId,
              type: "sale",
              description: action.product,
              quantity: action.quantity,
              unitPrice: action.unitPrice,
              totalAmount: action.totalAmount,
              transactionDate: action.transactionDate,
              notes: action.notes || "Confirmed from AI assistant",
              createdAt: now,
            },
            ...prev.businessTransactions,
          ];
          next.auditLogs = appendAudit(
            prev,
            "ai_action.confirmed_sale",
            `User confirmed AI-drafted sale: ${action.quantity} × ${action.product}`,
            targetMsg.workspaceId
          );
        } else if (action.kind === "create_business_expense") {
          next.businessTransactions = [
            {
              id: makeId("btx"),
              workspaceId: targetMsg.workspaceId,
              type: "expense",
              description: action.description,
              category: action.category,
              totalAmount: action.amount,
              transactionDate: action.transactionDate,
              notes: action.notes || "Confirmed from AI assistant",
              createdAt: now,
            },
            ...prev.businessTransactions,
          ];
          next.auditLogs = appendAudit(
            prev,
            "ai_action.confirmed_business_expense",
            `User confirmed AI-drafted expense: ${action.description}`,
            targetMsg.workspaceId
          );
        } else if (action.kind === "create_personal_task") {
          next.tasks = [
            {
              id: makeId("task"),
              workspaceId: targetMsg.workspaceId,
              title: action.title,
              status: "todo",
              priority: action.priority,
              dueDate: action.dueDate,
              createdAt: now,
              updatedAt: now,
            },
            ...prev.tasks,
          ];
          next.auditLogs = appendAudit(
            prev,
            "ai_action.confirmed_task",
            `User confirmed AI-drafted task: ${action.title}`,
            targetMsg.workspaceId
          );
        } else if (action.kind === "create_personal_expense") {
          next.personalExpenses = [
            {
              id: makeId("pexp"),
              workspaceId: targetMsg.workspaceId,
              description: action.description,
              amount: action.amount,
              category: action.category,
              expenseDate: action.expenseDate,
              createdAt: now,
            },
            ...prev.personalExpenses,
          ];
          next.auditLogs = appendAudit(
            prev,
            "ai_action.confirmed_personal_expense",
            `User confirmed AI-drafted personal expense: ${action.description}`,
            targetMsg.workspaceId
          );
        }

        return next;
      });
    },

    cancelProposedAction(messageId) {
      setState((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === messageId ? { ...m, actionStatus: "cancelled" as const } : m
        ),
        auditLogs: appendAudit(
          prev,
          "ai_action.cancelled",
          "User cancelled AI-proposed record change"
        ),
      }));
    },

    recordClientUsage(inputTokens, outputTokens, costUsd) {
      setState((prev) => ({
        ...prev,
        aiUsage: {
          ...prev.aiUsage,
          requestsThisMonth: prev.aiUsage.requestsThisMonth + 1,
          inputTokens: prev.aiUsage.inputTokens + inputTokens,
          outputTokens: prev.aiUsage.outputTokens + outputTokens,
          estimatedCostUsd: Number((prev.aiUsage.estimatedCostUsd + costUsd).toFixed(6)),
        },
      }));
    },

    setDemoPlanPreview(tier) {
      const def = PLAN_DEFINITIONS[tier];
      setState((prev) => ({
        ...prev,
        subscription: {
          tier,
          status: "demo",
          billingNotice:
            "Previewing plan limits in Demo Mode. No payment was processed.",
        },
        aiUsage: {
          ...prev.aiUsage,
          monthlyLimit: def.limits.aiRequestsPerMonth,
        },
        auditLogs: appendAudit(
          prev,
          "subscription.demo_preview_changed",
          `Switched Demo Mode plan preview to ${def.name} (no billing)`
        ),
      }));
    },

    logAudit(action, summary, workspaceId) {
      setState((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev, action, summary, workspaceId),
      }));
    },

    resetDemoData() {
      setState(DEFAULT_STATE);
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore
      }
    },
  };

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return ctx;
}
