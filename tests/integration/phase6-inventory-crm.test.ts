// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, beforeEach, expect, vi } from "vitest";
import { app } from "../../worker/index";
import {
  createTestD1Database,
  createTestKV,
  createTestR2Bucket,
} from "../helpers/cloudflare-shims";

const BIZ = "/api/business";
const WS1 = "00000000-0000-4000-8000-000000000012";
const WS2 = "00000000-0000-4000-8000-000000000013";

function createEnv() {
  const { d1 } = createTestD1Database();
  const { r2 } = createTestR2Bucket();
  const { kv } = createTestKV();
  return {
    DB: d1,
    R2: r2,
    SOLVIA_CACHE: kv,
    AI: { run: vi.fn().mockResolvedValue({ response: "AI ok" }) },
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
    BETTER_AUTH_SECRET: "phase6-test-secret-with-at-least-32-characters-xyz",
  };
}

function makeClient(env: ReturnType<typeof createEnv>, ws = WS1) {
  const headers = {
    "X-Solvia-Demo": "true",
    "X-Timezone": "Asia/Manila",
    "X-Workspace-Id": ws,
    "Content-Type": "application/json",
  };
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(
      path,
      { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined },
      env
    );
    const data = (await res.json().catch(() => null)) as any;
    return { status: res.status, data };
  };
  return {
    get: (p: string) => send("GET", p),
    post: (p: string, b?: unknown) => send("POST", p, b),
    patch: (p: string, b?: unknown) => send("PATCH", p, b),
    del: (p: string) => send("DELETE", p),
  };
}

describe("Phase 6 — Inventory, Stock Management, Suppliers & Advanced CRM", () => {
  let env: ReturnType<typeof createEnv>;
  let api: ReturnType<typeof makeClient>;
  let apiOther: ReturnType<typeof makeClient>;

  beforeEach(() => {
    env = createEnv();
    api = makeClient(env, WS1);
    apiOther = makeClient(env, WS2);
  });

  it("tracks product stock, enforces unit precision, prevents negative stock, and raises alerts", async () => {
    const prod = await api.post(`${BIZ}/products`, {
      name: "Whole Milk",
      sellingPriceMinor: 12000,
      category: "Dairy",
    });
    expect(prod.status).toBe(201);
    const pid = prod.data.product.id;

    // Enable tracking with opening stock of 10 pieces, min threshold 4
    const inv = await api.patch(`${BIZ}/inventory/products/${pid}`, {
      trackInventory: true,
      unitOfMeasure: "pieces",
      minStockLevel: 4,
      costPerUnitMinor: 8000,
      openingStock: 10,
    });
    expect(inv.status).toBe(200);
    expect(inv.data.openingMovement.newQuantity).toBe(10);

    // Whole-number unit rejects decimals
    const badDec = await api.post(`${BIZ}/inventory/adjustments`, {
      productId: pid,
      movementType: "manual_adjustment",
      quantityDelta: -1.5,
      reason: "Invalid decimal test",
    });
    expect(badDec.status).toBe(400);

    // Deduction past zero is blocked (backorders disabled by default)
    const tooMuch = await api.post(`${BIZ}/inventory/adjustments`, {
      productId: pid,
      movementType: "damaged_stock",
      quantityDelta: -15,
      reason: "Should fail negative stock",
    });
    expect(tooMuch.status).toBe(409);

    // Deduct 7 -> balance 3 -> triggers low_stock alert (<= 4)
    const adj = await api.post(`${BIZ}/inventory/adjustments`, {
      productId: pid,
      movementType: "damaged_stock",
      quantityDelta: -7,
      reason: "Expired batch",
    });
    expect(adj.status).toBe(201);
    expect(adj.data.movement.newQuantity).toBe(3);

    const ov = await api.get(`${BIZ}/inventory/overview`);
    expect(ov.status).toBe(200);
    expect(ov.data.summary.lowStockCount).toBe(1);
    expect(ov.data.alerts.some((a: any) => a.alertType === "low_stock")).toBe(true);
  });

  it("transfers stock atomically across locations and isolates workspaces", async () => {
    const prod = await api.post(`${BIZ}/products`, { name: "Coffee Beans", sellingPriceMinor: 35000 });
    const pid = prod.data.product.id;
    await api.patch(`${BIZ}/inventory/products/${pid}`, {
      trackInventory: true,
      unitOfMeasure: "kilograms",
      openingStock: 10.5,
      costPerUnitMinor: 20000,
    });

    const locsBefore = await api.get(`${BIZ}/inventory/locations`);
    const mainLocId = locsBefore.data.locations[0].id;
    const branch = await api.post(`${BIZ}/inventory/locations`, { name: "Branch 2" });
    expect(branch.status).toBe(201);
    const branchId = branch.data.location.id;

    // Decimal transfer works for kilograms
    const trf = await api.post(`${BIZ}/inventory/transfers`, {
      productId: pid,
      fromLocationId: mainLocId,
      toLocationId: branchId,
      quantity: 3.25,
      reason: "Branch replenishment",
    });
    expect(trf.status).toBe(201);
    expect(trf.data.outMovement.newQuantity).toBe(7.25);
    expect(trf.data.inMovement.newQuantity).toBe(3.25);

    // Other workspace cannot access WS1 inventory
    const forbidden = await apiOther.get(`${BIZ}/inventory/overview`);
    expect(forbidden.status).toBe(403);
  });

  it("deducts stock automatically on finalized sales and restocks only on approved refund", async () => {
    const prod = await api.post(`${BIZ}/products`, { name: "Matcha Cup", sellingPriceMinor: 15000 });
    const pid = prod.data.product.id;
    await api.patch(`${BIZ}/inventory/products/${pid}`, {
      trackInventory: true,
      unitOfMeasure: "pieces",
      openingStock: 20,
      costPerUnitMinor: 6000,
    });

    const sale = await api.post(`${BIZ}/transactions`, {
      transactionDate: "2026-12-31",
      items: [{ itemType: "product", itemReferenceId: pid, quantity: 4, unitPriceMinor: 15000 }],
      paymentMethod: "cash",
      paymentStatus: "paid",
    });
    expect(sale.status).toBe(201);

    let ov = await api.get(`${BIZ}/inventory/overview`);
    let row = ov.data.products.find((p: any) => p.id === pid);
    expect(row.currentStock).toBe(16);

    // Refund with explicit restockItems returns 2 units to inventory
    const refund = await api.post(`${BIZ}/transactions/${sale.data.transaction.id}/refunds`, {
      amountMinor: 30000,
      reason: "Returned unopened",
      refundDate: "2026-12-31",
      restockItems: [{ productId: pid, quantity: 2 }],
    });
    expect(refund.status).toBe(201);

    ov = await api.get(`${BIZ}/inventory/overview`);
    row = ov.data.products.find((p: any) => p.id === pid);
    expect(row.currentStock).toBe(18);
  });

  it("manages suppliers, POs, partial->complete receiving, and weighted average cost", async () => {
    const sup = await api.post(`${BIZ}/suppliers`, {
      name: "Manila Beans Co.",
      contactPerson: "Ana Cruz",
    });
    expect(sup.status).toBe(201);
    const sid = sup.data.supplier.id;

    const prod = await api.post(`${BIZ}/products`, { name: "Espresso Roast", sellingPriceMinor: 40000 });
    const pid = prod.data.product.id;
    await api.patch(`${BIZ}/inventory/products/${pid}`, {
      trackInventory: true,
      unitOfMeasure: "pieces",
      openingStock: 10,
      costPerUnitMinor: 10000, // ₱100.00
    });

    // Creating a PO does NOT change stock
    const po = await api.post(`${BIZ}/purchases`, {
      supplierId: sid,
      orderDate: "2026-12-31",
      items: [{ productId: pid, orderedQuantity: 10, unitCostMinor: 20000 }], // ₱200.00
    });
    expect(po.status).toBe(201);
    const poId = po.data.purchase.id;

    let ov = await api.get(`${BIZ}/inventory/overview`);
    expect(ov.data.products.find((p: any) => p.id === pid).currentStock).toBe(10);

    // Partial receive: 4 accepted, 1 damaged -> stock becomes 14
    const r1 = await api.post(`${BIZ}/purchases/${poId}/receive`, {
      receivedDate: "2026-12-31",
      items: [{ productId: pid, receivedQuantity: 5, acceptedQuantity: 4, damagedQuantity: 1 }],
    });
    expect(r1.status).toBe(201);
    expect(r1.data.status).toBe("partially_received");

    // Weighted avg cost: (10*10000 + 4*20000) / 14 = 180000 / 14 = 12857
    ov = await api.get(`${BIZ}/inventory/overview`);
    const pAfterPartial = ov.data.products.find((p: any) => p.id === pid);
    expect(pAfterPartial.currentStock).toBe(14);
    expect(pAfterPartial.costPerUnitMinor).toBe(12857);

    // Receive remaining 6 -> status becomes received
    const r2 = await api.post(`${BIZ}/purchases/${poId}/receive`, {
      receivedDate: "2026-12-31",
      items: [{ productId: pid, receivedQuantity: 6, acceptedQuantity: 6, damagedQuantity: 0 }],
    });
    expect(r2.status).toBe(201);
    expect(r2.data.status).toBe("received");
  });

  it("computes CRM customer segments and supports follow-up CRUD", async () => {
    const cust = await api.post(`${BIZ}/customers`, { name: "Carlos Reyes" });
    const cid = cust.data.customer.id;
    const cust2 = await api.post(`${BIZ}/customers`, { name: "Small Buyer" });
    await api.post(`${BIZ}/transactions`, {
      customerId: cust2.data.customer.id,
      transactionDate: "2026-12-30",
      items: [{ itemType: "custom", itemName: "Snack", quantity: 1, unitPriceMinor: 10000 }],
      paymentStatus: "paid",
    });

    await api.post(`${BIZ}/transactions`, {
      customerId: cid,
      transactionDate: "2026-12-30",
      items: [{ itemType: "custom", itemName: "Order 1", quantity: 1, unitPriceMinor: 300000 }],
      paymentStatus: "paid",
    });
    await api.post(`${BIZ}/transactions`, {
      customerId: cid,
      transactionDate: "2026-12-31",
      items: [{ itemType: "custom", itemName: "Order 2", quantity: 1, unitPriceMinor: 300000 }],
      paymentStatus: "paid",
    });

    const seg = await api.get(`${BIZ}/customers/segments`);
    expect(seg.status).toBe(200);
    expect(seg.data.segments.returning.some((c: any) => c.id === cid)).toBe(true);
    expect(seg.data.segments.high_value.some((c: any) => c.id === cid)).toBe(true);

    const fu = await api.post(`${BIZ}/customers/follow-ups`, {
      customerId: cid,
      title: "Check order satisfaction",
      purpose: "satisfaction",
      dueDate: "2027-01-05",
      priority: "high",
    });
    expect(fu.status).toBe(201);
    const fuId = fu.data.followup.id;

    const done = await api.patch(`${BIZ}/customers/follow-ups/${fuId}`, { status: "completed" });
    expect(done.status).toBe(200);
    expect(done.data.followup.status).toBe("completed");
  });
});
