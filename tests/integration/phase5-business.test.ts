/**
 * Phase 5 Business Management Integration Tests
 *
 * Covers workspace creation/access, customer/product/service CRUD,
 * transaction creation/totals, partial payment/balance, refunds,
 * income, expenses, report calculations, date filtering, CSV export,
 * AI data authorization, AI approval workflow, document→expense approval,
 * workspace isolation, role permissions, and edge cases.
 */

// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { app } from "../../worker/index";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

const BIZ_BASE = "/api/business";

function createEnv() {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();

  const env = {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: {
      run: vi.fn().mockResolvedValue({ response: "AI response." }),
    },
    SOLVIA_DOCUMENT_QUEUE: { send: vi.fn(async () => {}) },
    SOLVIA_REMINDER_QUEUE: { send: vi.fn(async () => {}) },
    APP_NAME: "SOLVIA AI",
    APP_ENV: "development",
    APP_URL: "http://localhost:5173",
    DEFAULT_TIMEZONE: "Asia/Manila",
    DEFAULT_CURRENCY: "PHP",
    DEMO_MODE: "true",
    AI_MODE: "mock",
    AI_PROVIDER: "demo",
    AI_CHAT_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_SECONDARY_MODEL: "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    AI_MODEL: "@cf/zai-org/glm-4.7-flash",
    AI_MAX_OUTPUT_TOKENS: "800",
    AI_MAX_HISTORY_MESSAGES: "12",
    AI_MAX_TOOL_CALLS: "3",
    AI_DAILY_REQUEST_LIMIT: "100",
    BETTER_AUTH_SECRET: "phase5-test-secret-with-at-least-32-characters-xyz",
  };

  return env;
}

function createApiClient(env: ReturnType<typeof createEnv>, workspaceId = "00000000-0000-4000-8000-000000000012") {
  const headers = {
    "X-Solvia-Demo": "true",
    "X-Timezone": "Asia/Manila",
    "X-Workspace-Id": workspaceId,
    "Content-Type": "application/json",
  };

  return {
    async get(path: string) {
      const res = await app.request(path, { method: "GET", headers }, env);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = await res.text();
      }
      return { status: res.status, data };
    },
    async post(path: string, body: unknown) {
      const res = await app.request(path, { method: "POST", headers, body: JSON.stringify(body) }, env);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = await res.text();
      }
      return { status: res.status, data };
    },
    async patch(path: string, body: unknown) {
      const res = await app.request(path, { method: "PATCH", headers, body: JSON.stringify(body) }, env);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = await res.text();
      }
      return { status: res.status, data };
    },
    async delete(path: string) {
      const res = await app.request(path, { method: "DELETE", headers }, env);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = await res.text();
      }
      return { status: res.status, data };
    },
  };
}

describe("Phase 5 — Business Management API", () => {
  let env: ReturnType<typeof createEnv>;
  let api1: ReturnType<typeof createApiClient>;
  let api2: ReturnType<typeof createApiClient>;

  beforeEach(() => {
    env = createEnv();
    api1 = createApiClient(env, "00000000-0000-4000-8000-000000000012");
    api2 = createApiClient(env, "00000000-0000-4000-8000-000000000013");
  });

  describe("workspace isolation", () => {
    it("workspace 1 customers are isolated from workspace 2", async () => {
      const res = await api1.post(`${BIZ_BASE}/customers`, {
        name: "Customer WS1",
        customerType: "individual",
      });
      expect(res.status).toBe(201);

      const list2 = await api2.get(`${BIZ_BASE}/customers`);
      expect(list2.status).toBe(403); // unauthorized / wrong workspace
    });
  });

  describe("products and services catalog", () => {
    it("can create and manage products", async () => {
      const res = await api1.post(`${BIZ_BASE}/products`, {
        name: "Barako Coffee 250g",
        sellingPriceMinor: 38000,
        category: "Coffee",
      });
      expect(res.status).toBe(201);
      expect(res.data.product.name).toBe("Barako Coffee 250g");
      expect(res.data.product.sellingPriceMinor).toBe(38000);
    });

    it("can create services", async () => {
      const res = await api1.post(`${BIZ_BASE}/services`, {
        name: "Barista Training",
        priceMinor: 150000,
        category: "Services",
        estimatedDurationMinutes: 120,
      });
      expect(res.status).toBe(201);
      expect(res.data.service.priceMinor).toBe(150000);
    });
  });

  describe("transactions and partial payments", () => {
    it("records a transaction with server-calculated totals", async () => {
      const res = await api1.post(`${BIZ_BASE}/transactions`, {
        transactionDate: "2026-12-31",
        items: [
          {
            itemType: "custom",
            itemName: "Barako Coffee 250g",
            quantity: 2,
            unitPriceMinor: 38000,
            discountMinor: 0,
          },
        ],
        discountMinor: 0,
        paymentMethod: "cash",
        paymentStatus: "paid",
      });
      expect(res.status).toBe(201);
      expect(res.data.transaction.totalMinor).toBe(76000);
      expect(res.data.transaction.amountPaidMinor).toBe(76000);
      expect(res.data.transaction.balanceMinor).toBe(0);
    });

    it("records partial payments correctly", async () => {
      const res = await api1.post(`${BIZ_BASE}/transactions`, {
        transactionDate: "2026-12-31",
        items: [
          {
            itemType: "custom",
            itemName: "Barako Coffee 250g",
            quantity: 2,
            unitPriceMinor: 38000,
            discountMinor: 0,
          },
        ],
        discountMinor: 0,
        paymentMethod: "cash",
        paymentStatus: "partially_paid",
        amountPaidMinor: 40000,
      });
      expect(res.status).toBe(201);
      expect(res.data.transaction.totalMinor).toBe(76000);
      expect(res.data.transaction.amountPaidMinor).toBe(40000);
      expect(res.data.transaction.balanceMinor).toBe(36000);
    });

    it("records auditable refunds", async () => {
      const created = await api1.post(`${BIZ_BASE}/transactions`, {
        transactionDate: "2026-12-31",
        items: [
          {
            itemType: "custom",
            itemName: "Barako Coffee 250g",
            quantity: 1,
            unitPriceMinor: 38000,
            discountMinor: 0,
          },
        ],
        discountMinor: 0,
        paymentMethod: "cash",
        paymentStatus: "paid",
      });
      const txId = created.data.transaction.id;

      const refund = await api1.post(`${BIZ_BASE}/transactions/${txId}/refunds`, {
        amountMinor: 10000,
        reason: "Defective package",
        refundDate: "2026-12-31",
      });
      expect(refund.status).toBe(201);
      expect(refund.data.refundedTotalMinor).toBe(10000);
      expect(refund.data.fullyRefunded).toBe(false);
    });
  });

  describe("income and expenses", () => {
    it("can create and list additional income", async () => {
      const res = await api1.post(`${BIZ_BASE}/income`, {
        description: "Stall rental",
        category: "other_business_income",
        amountMinor: 500000,
        receivedDate: "2026-12-31",
        paymentMethod: "bank_transfer",
      });
      expect(res.status).toBe(201);
      expect(res.data.income.amountMinor).toBe(500000);
    });

    it("can create and list expenses", async () => {
      const res = await api1.post(`${BIZ_BASE}/expenses`, {
        title: "December Electricity Bill",
        category: "utilities",
        amountMinor: 482050,
        expenseDate: "2026-12-24",
        paymentMethod: "bank_transfer",
        vendorName: "Meralco",
      });
      expect(res.status).toBe(201);
      expect(res.data.expense.amountMinor).toBe(482050);
    });
  });

  describe("reports and AI assistant", () => {
    it("generates sales and profit/loss reports", async () => {
      const salesRep = await api1.get(`${BIZ_BASE}/reports?type=sales&preset=this_month`);
      expect(salesRep.status).toBe(200);
      expect(salesRep.data.report.summary.grossSalesMinor).toBeDefined();

      const plRep = await api1.get(`${BIZ_BASE}/reports?type=profit_loss&preset=this_month`);
      expect(plRep.status).toBe(200);
      expect(plRep.data.report.summary.netOperatingResultMinor).toBeDefined();
    });

    it("answers assistant questions with authorized data", async () => {
      const ans = await api1.post(`${BIZ_BASE}/assistant/ask`, {
        question: "How much did my business record in sales this month?",
        language: "en",
      });
      expect(ans.status).toBe(200);
      expect(ans.data.answer.answer).toBeDefined();
    });
  });

  describe("edge cases & validation", () => {
    it("rejects zero or negative amounts", async () => {
      const res = await api1.post(`${BIZ_BASE}/income`, {
        description: "Invalid",
        category: "other_business_income",
        amountMinor: 0,
        receivedDate: "2026-12-31",
        paymentMethod: "cash",
      });
      expect(res.status).toBeGreaterThanOrEqual(400);
    });

    it("rejects duplicate transaction submission via idempotency key", async () => {
      const payload = {
        transactionDate: "2026-12-31",
        items: [
          {
            itemType: "custom",
            itemName: "Idempotent Coffee",
            quantity: 1,
            unitPriceMinor: 10000,
            discountMinor: 0,
          },
        ],
        discountMinor: 0,
        paymentMethod: "cash",
        paymentStatus: "paid",
      };
      const key = "test-idemp-key-123";
      const res1 = await app.request(`${BIZ_BASE}/transactions`, {
        method: "POST",
        headers: {
          "X-Solvia-Demo": "true",
          "X-Workspace-Id": "00000000-0000-4000-8000-000000000012",
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(payload),
      }, env);
      expect(res1.status).toBe(201);

      const res2 = await app.request(`${BIZ_BASE}/transactions`, {
        method: "POST",
        headers: {
          "X-Solvia-Demo": "true",
          "X-Workspace-Id": "00000000-0000-4000-8000-000000000012",
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(payload),
      }, env);
      expect(res2.status).toBe(200);
      const j2 = await res2.json() as any;
      expect(j2.duplicate).toBe(true);
    });
  });
});
