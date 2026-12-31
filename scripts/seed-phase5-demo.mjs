// SOLVIA Phase 5 demo-data seeder (dev only).
// Seeds a realistic set of Business Desk records into the demo user's business
// workspace through the real Phase 5 API (so validation, totals, snapshots and
// audit logs are all exercised). Requires `npm run dev` + demo auth.
//
// Usage: node scripts/seed-phase5-demo.mjs
// The script refuses to run if the target business workspace already contains
// transactions, so re-seeding requires scripts/reset-phase5-demo.sql first.
const BASE = process.env.SOLVIA_BASE_URL || "http://localhost:5173";
const baseHeaders = { "X-Solvia-Demo": "true", "X-Timezone": "Asia/Manila", "Content-Type": "application/json" };

let wsId = "";

async function raw(method, path, body, extraHeaders = {}) {
  const headers = { ...baseHeaders, ...extraHeaders };
  if (wsId) headers["X-Workspace-Id"] = wsId;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { ok: res.ok, status: res.status, json };
}

async function api(method, path, body, extraHeaders = {}) {
  const r = await raw(method, path, body, extraHeaders);
  if (!r.ok) {
    console.log("ERR", method, path, r.status, JSON.stringify(r.json));
    throw new Error(`API ${method} ${path} failed with ${r.status}`);
  }
  return r.json;
}

// ---------------------------------------------------------------------------
// 0. Resolve demo business workspace
// ---------------------------------------------------------------------------
const wsRes = await raw("GET", "/api/workspaces");
if (!wsRes.ok) {
  console.error("Could not load workspaces. Is the dev server running with demo mode enabled?");
  process.exit(1);
}
const businessWorkspaces = (wsRes.json.workspaces ?? []).filter((w) => w.type === "business");
const target =
  businessWorkspaces.find((w) => w.name === "Kapehan ni Maria") ?? businessWorkspaces[0];
if (!target) {
  console.error("No business workspace found for the demo user. Seed the demo workspace first.");
  process.exit(1);
}
wsId = target.id;
console.log("Seeding business workspace:", target.name, wsId);

const existing = await api("GET", "/api/business/transactions?preset=all");
if ((existing.pagination?.total ?? 0) > 0) {
  console.log("Workspace already has transactions. Run scripts/reset-phase5-demo.sql on local D1 before re-seeding.");
  process.exit(0);
}

// Cancel any left-over pending proposals so the approvals panel starts clean.
const oldProps = await api("GET", "/api/business/actions?status=pending");
for (const p of oldProps.proposals ?? []) await api("POST", `/api/business/actions/${p.id}/cancel`);

// ---------------------------------------------------------------------------
// 1. Customers
// ---------------------------------------------------------------------------
const customerSpecs = [
  { name: "Ana Reyes", customerType: "individual", phone: "09171234567", email: "ana.reyes@example.com", address: "Brgy. Poblacion, Batangas", notes: "Prefers barako beans; regular weekend buyer." },
  { name: "Ben Cruz", customerType: "individual", phone: "09281234567", notes: "Office orders every Friday." },
  { name: "Sofia's Cafe", customerType: "business", phone: "043-723-1111", email: "orders@sofiascafe.example", address: "Ayala Highway, Lipa City", notes: "Buys beans in bulk every two weeks." },
  { name: "Tomas Hardware", customerType: "business", phone: "043-723-2222", notes: "Orders merienda for staff meetings." },
  { name: "Liza Mendoza", customerType: "individual", phone: "09191234567", email: "liza.m@example.com", notes: "Allergic to peanuts." },
];
const customers = {};
for (const c of customerSpecs) {
  const r = await api("POST", "/api/business/customers", c);
  customers[c.name] = r.customer;
}

// ---------------------------------------------------------------------------
// 2. Catalogue: products & services
// ---------------------------------------------------------------------------
const productSpecs = [
  { name: "Barako Coffee 250g", sku: "KAP-250", category: "Coffee beans", sellingPriceMinor: 38000, description: "100% Batangas barako, medium roast, 250g bag." },
  { name: "Barako Coffee 500g", sku: "KAP-500", category: "Coffee beans", sellingPriceMinor: 72000, description: "Family-size bag of medium roast barako." },
  { name: "Spanish Latte (Hot)", sku: "DRK-SL", category: "Drinks", sellingPriceMinor: 15000, description: "Espresso with condensed and fresh milk." },
  { name: "Iced Americano", sku: "DRK-IA", category: "Drinks", sellingPriceMinor: 12000, description: "Double shot over ice." },
  { name: "Ensaymada", sku: "PST-ENS", category: "Pastries", sellingPriceMinor: 7500, description: "Soft brioche with butter and sugar." },
  { name: "Pandesal (dozen)", sku: "PST-PAN", category: "Pastries", sellingPriceMinor: 6000, description: "Freshly baked every morning." },
  { name: "SOLVIA Ceramic Mug", sku: "MRCH-MUG", category: "Merch", sellingPriceMinor: 35000, description: "12oz matte ceramic mug with lid." },
  { name: "Cold Brew Bottle 1L", sku: "DRK-CB1L", category: "Drinks", sellingPriceMinor: 45000, description: "Slow-steeped 18 hours." },
  { name: "Seasonal Ube Latte", sku: "DRK-UL", category: "Drinks", sellingPriceMinor: 18000, description: "Limited holiday drink (retired)." },
];
const products = {};
for (const p of productSpecs) {
  const r = await api("POST", "/api/business/products", p);
  products[p.name] = r.product;
}
// Archive one product so the catalogue shows active/inactive states.
await api("POST", `/api/business/products/${products["Seasonal Ube Latte"].id}/archive`);

const serviceSpecs = [
  { name: "Coffee Cart Catering", category: "Events", priceMinor: 850000, estimatedDurationMinutes: 240, description: "Mobile bar with two baristas for up to 60 guests." },
  { name: "Barista Basics Workshop", category: "Training", priceMinor: 1200000, estimatedDurationMinutes: 180, description: "Hands-on home brewing and milk steaming class." },
  { name: "Office Coffee Subscription", category: "Subscriptions", priceMinor: 550000, estimatedDurationMinutes: 60, description: "Monthly delivery and setup for offices." },
];
const services = {};
for (const s of serviceSpecs) {
  const r = await api("POST", "/api/business/services", s);
  services[s.name] = r.service;
}

// ---------------------------------------------------------------------------
// 3. Transactions (sales) — December 2026 + November 2026 for comparisons
// ---------------------------------------------------------------------------
const line = (kind, name, quantity, unitPriceMinor, discountMinor = 0) => {
  if (kind === "product") return { itemType: "product", itemReferenceId: products[name].id, quantity, unitPriceMinor, discountMinor };
  if (kind === "service") return { itemType: "service", itemReferenceId: services[name].id, quantity, unitPriceMinor, discountMinor };
  return { itemType: "custom", itemReferenceId: null, itemName: name, quantity, unitPriceMinor, discountMinor };
};

const saleSpecs = [
  { key: "sale-01", customer: "Ana Reyes", date: "2026-12-01", method: "cash", status: "paid", items: [line("product", "Barako Coffee 250g", 2, 38000), line("product", "Ensaymada", 4, 7500)] },
  { key: "sale-02", customer: "Sofia's Cafe", date: "2026-12-03", method: "bank_transfer", status: "paid", discountMinor: 20000, notes: "Bulk order — 10 bags, repeat customer discount.", items: [line("product", "Barako Coffee 500g", 10, 72000)] },
  { key: "sale-03", customer: null, date: "2026-12-05", method: "cash", status: "paid", items: [line("product", "Spanish Latte (Hot)", 2, 15000), line("product", "Pandesal (dozen)", 1, 6000)] },
  { key: "sale-04", customer: "Ben Cruz", date: "2026-12-08", method: "ewallet", status: "paid", items: [line("product", "Cold Brew Bottle 1L", 3, 45000), line("product", "Iced Americano", 2, 12000)] },
  { key: "sale-05", customer: "Tomas Hardware", date: "2026-12-10", method: "bank_transfer", status: "partially_paid", paidMinor: 300000, notes: "50% deposit for the workshop; balance on the event date.", items: [line("service", "Barista Basics Workshop", 1, 1200000)] },
  { key: "sale-06", customer: "Liza Mendoza", date: "2026-12-12", method: "cash", status: "paid", items: [line("product", "SOLVIA Ceramic Mug", 1, 35000), line("product", "Barako Coffee 250g", 1, 38000)] },
  { key: "sale-07", customer: "Ana Reyes", date: "2026-12-15", method: "card", status: "partially_paid", paidMinor: 100000, items: [line("product", "Barako Coffee 500g", 2, 72000)] },
  { key: "sale-08", customer: "Sofia's Cafe", date: "2026-12-18", method: "bank_transfer", status: "paid", items: [line("product", "Barako Coffee 500g", 6, 72000), line("product", "Barako Coffee 250g", 4, 38000)] },
  { key: "sale-09", customer: "Ben Cruz", date: "2026-12-20", method: "cash", status: "paid", items: [line("product", "Ensaymada", 12, 7500), line("product", "Spanish Latte (Hot)", 6, 15000)] },
  { key: "sale-10", customer: "Liza Mendoza", date: "2026-12-22", method: "ewallet", status: "unpaid", notes: "Pickup order — promised to pay before Christmas.", items: [line("product", "Cold Brew Bottle 1L", 2, 45000)] },
  { key: "sale-11", customer: "Tomas Hardware", date: "2026-12-27", method: "ewallet", status: "paid", items: [line("service", "Coffee Cart Catering", 1, 850000)] },
  { key: "sale-12", customer: "Ana Reyes", date: "2026-12-28", method: "cash", status: "paid", items: [line("product", "Spanish Latte (Hot)", 2, 15000), line("product", "Ensaymada", 2, 7500)] },
  { key: "sale-13", customer: null, date: "2026-12-29", method: "cash", status: "paid", items: [line("product", "Pandesal (dozen)", 3, 6000), line("product", "Iced Americano", 1, 12000)] },
  { key: "sale-14", customer: "Sofia's Cafe", date: "2026-12-30", method: "bank_transfer", status: "paid", notes: "Year-end restock.", items: [line("product", "Barako Coffee 250g", 8, 38000), line("custom", "Delivery fee", 1, 15000)] },
  { key: "sale-15", customer: "Ben Cruz", date: "2026-12-31", method: "cash", status: "partially_paid", paidMinor: 50000, notes: "New Year's Eve order.", items: [line("product", "Barako Coffee 500g", 1, 72000), line("product", "Ensaymada", 4, 7500)] },
  // November 2026 (previous period for "Compare this month with last month")
  { key: "sale-16", customer: "Sofia's Cafe", date: "2026-11-06", method: "bank_transfer", status: "paid", items: [line("product", "Barako Coffee 500g", 8, 72000)] },
  { key: "sale-17", customer: "Ana Reyes", date: "2026-11-11", method: "cash", status: "paid", items: [line("product", "Barako Coffee 250g", 2, 38000), line("product", "Ensaymada", 3, 7500)] },
  { key: "sale-18", customer: "Tomas Hardware", date: "2026-11-14", method: "ewallet", status: "paid", items: [line("service", "Coffee Cart Catering", 1, 850000)] },
  { key: "sale-19", customer: "Ben Cruz", date: "2026-11-20", method: "cash", status: "paid", items: [line("product", "Cold Brew Bottle 1L", 2, 45000), line("product", "Spanish Latte (Hot)", 3, 15000)] },
  { key: "sale-20", customer: "Liza Mendoza", date: "2026-11-25", method: "card", status: "paid", items: [line("product", "SOLVIA Ceramic Mug", 2, 35000), line("product", "Barako Coffee 250g", 1, 38000)] },
  { key: "sale-21", customer: "Sofia's Cafe", date: "2026-11-28", method: "bank_transfer", status: "partially_paid", paidMinor: 400000, items: [line("service", "Office Coffee Subscription", 1, 550000)] },
  // October 2026 for the "this year" view
  { key: "sale-22", customer: "Tomas Hardware", date: "2026-10-16", method: "cash", status: "paid", items: [line("service", "Barista Basics Workshop", 1, 1200000)] },
  { key: "sale-23", customer: "Ana Reyes", date: "2026-10-21", method: "cash", status: "paid", items: [line("product", "Barako Coffee 250g", 3, 38000), line("product", "Pandesal (dozen)", 2, 6000)] },
];

const transactions = {};
for (const s of saleSpecs) {
  const body = {
    customerId: s.customer ? customers[s.customer].id : null,
    transactionDate: s.date,
    paymentMethod: s.method,
    paymentStatus: s.status,
    ...(s.status === "partially_paid" ? { amountPaidMinor: s.paidMinor ?? 0 } : {}),
    discountMinor: s.discountMinor ?? 0,
    notes: s.notes ?? null,
    items: s.items,
  };
  const r = await api("POST", "/api/business/transactions", body, { "Idempotency-Key": `seed-${s.key}` });
  transactions[s.key] = r.transaction;
}

// Full refund on sale-03 (retains the original transaction + adds an auditable refund record).
await api("POST", `/api/business/transactions/${transactions["sale-03"].id}/refunds`, {
  amountMinor: transactions["sale-03"].totalMinor,
  reason: "Customer changed order (both drinks returned).",
  refundDate: "2026-12-05",
});
// Partial refund on sale-06.
await api("POST", `/api/business/transactions/${transactions["sale-06"].id}/refunds`, {
  amountMinor: 35000,
  reason: "Mug had a small chip; refunded the mug only.",
  refundDate: "2026-12-13",
});

// ---------------------------------------------------------------------------
// 4. Additional business income (not sales)
// ---------------------------------------------------------------------------
const incomeSpecs = [
  { description: "Supplier rebate — Magnolia dairy", category: "other_business_income", amountMinor: 85000, receivedDate: "2026-12-09", paymentMethod: "bank_transfer", notes: "Quarterly volume rebate." },
  { description: "Rent from coffee cart space (Dec)", category: "miscellaneous_income", amountMinor: 350000, receivedDate: "2026-12-15", paymentMethod: "ewallet", customerId: customers["Tomas Hardware"].id, notes: "Tomas Hardware rents the corner space on weekends." },
  { description: "Barista workshop referral fee", category: "service_revenue", amountMinor: 150000, receivedDate: "2026-12-27", paymentMethod: "cash", notes: "Referral from a partner cafe." },
  { description: "Supplier rebate — November", category: "other_business_income", amountMinor: 60000, receivedDate: "2026-11-12", paymentMethod: "bank_transfer" },
];

// ---------------------------------------------------------------------------
// 5. Expenses
// ---------------------------------------------------------------------------
const expenseSpecs = [
  { title: "Shop rent — December", category: "rent", amountMinor: 1800000, expenseDate: "2026-12-01", paymentMethod: "bank_transfer", vendorName: "Lim Family Realty", notes: "Ground floor commercial space." },
  { title: "Meralco electricity — November bill", category: "utilities", amountMinor: 487500, expenseDate: "2026-12-06", paymentMethod: "bank_transfer", vendorName: "Meralco" },
  { title: "PLDT Fibr internet", category: "internet", amountMinor: 169900, expenseDate: "2026-12-05", paymentMethod: "ewallet", vendorName: "PLDT", notes: "Plan 1699, account ending 4821." },
  { title: "Coffee beans supply — December", category: "supplies", amountMinor: 1250000, expenseDate: "2026-12-07", paymentMethod: "bank_transfer", vendorName: "Amadeo Farmers Coop" },
  { title: "Dairy & pastries supplies", category: "supplies", amountMinor: 640000, expenseDate: "2026-12-12", paymentMethod: "cash", vendorName: "Magnolia & Panaderia Lyon" },
  { title: "Espresso tamper & knock box", category: "equipment", amountMinor: 395000, expenseDate: "2026-12-13", paymentMethod: "card", vendorName: "Barista Warehouse PH" },
  { title: "Delivery rider fuel", category: "transportation", amountMinor: 120000, expenseDate: "2026-12-18", paymentMethod: "cash", vendorName: "Rider fees" },
  { title: "Facebook ads boost", category: "marketing", amountMinor: 300000, expenseDate: "2026-12-20", paymentMethod: "card", vendorName: "Meta Platforms" },
  { title: "Part-time barista (Dec 16–31)", category: "staff_costs", amountMinor: 1250000, expenseDate: "2026-12-31", paymentMethod: "bank_transfer", vendorName: "JM Dela Cruz" },
  { title: "Espresso machine descaling", category: "maintenance", amountMinor: 250000, expenseDate: "2026-12-23", paymentMethod: "cash", vendorName: "Cafe Tech Services" },
  { title: "Packaging & cup supplies", category: "supplies", amountMinor: 285000, expenseDate: "2026-12-29", paymentMethod: "ewallet", vendorName: "PackMaster PH" },
  // November
  { title: "Shop rent — November", category: "rent", amountMinor: 1800000, expenseDate: "2026-11-01", paymentMethod: "bank_transfer", vendorName: "Lim Family Realty" },
  { title: "Meralco electricity — October bill", category: "utilities", amountMinor: 452000, expenseDate: "2026-11-06", paymentMethod: "bank_transfer", vendorName: "Meralco" },
  { title: "PLDT Fibr internet — November", category: "internet", amountMinor: 169900, expenseDate: "2026-11-05", paymentMethod: "ewallet", vendorName: "PLDT" },
  { title: "Coffee beans supply — November", category: "supplies", amountMinor: 980000, expenseDate: "2026-11-09", paymentMethod: "bank_transfer", vendorName: "Amadeo Farmers Coop" },
  { title: "Part-time barista (Nov)", category: "staff_costs", amountMinor: 1100000, expenseDate: "2026-11-30", paymentMethod: "bank_transfer", vendorName: "JM Dela Cruz" },
  // October
  { title: "Shop rent — October", category: "rent", amountMinor: 1800000, expenseDate: "2026-10-01", paymentMethod: "bank_transfer", vendorName: "Lim Family Realty" },
  { title: "Meralco electricity — September bill", category: "utilities", amountMinor: 430000, expenseDate: "2026-10-06", paymentMethod: "bank_transfer", vendorName: "Meralco" },
  { title: "Coffee beans supply — October", category: "supplies", amountMinor: 910000, expenseDate: "2026-10-10", paymentMethod: "bank_transfer", vendorName: "Amadeo Farmers Coop" },
];

// ---------------------------------------------------------------------------
// 6. Phase 3 document → expense draft → explicit approval (if the demo Meralco
//    document exists in this workspace, inserted by scripts/seed-phase4-demo-document.sql)
// ---------------------------------------------------------------------------
const docs = await api("GET", "/api/business/documents");
const meralco = (docs.documents ?? []).find((d) => /meralco/i.test(d.fileName || "") || /meralco/i.test(d.originalFilename || ""));
let docExpense = null;
if (meralco) {
  const suggestion = await api("GET", `/api/business/documents/${meralco.id}/suggestion`);
  const s = suggestion.suggestion;
  const proposed = await api("POST", `/api/business/documents/${meralco.id}/proposals`, {});
  if (proposed.proposal) {
    const approved = await api("POST", `/api/business/actions/${proposed.proposal.id}/approve`, {});
    docExpense = approved.resource?.record ?? null;
    console.log("Document bridge: created & approved expense draft from", s.fileName, "amount", s.amountDueMinor);
  } else {
    console.log("Document bridge: proposal skipped", JSON.stringify(proposed.skipped));
  }
} else {
  console.log("No Meralco demo document in this workspace; skipping document→expense demo.");
}

const decOnlyExpenses = expenseSpecs.filter((e) => e.expenseDate.startsWith("2026-12"));
for (const e of decOnlyExpenses) await api("POST", "/api/business/expenses", e);
const otherExpenses = expenseSpecs.filter((e) => !e.expenseDate.startsWith("2026-12"));
for (const e of otherExpenses) await api("POST", "/api/business/expenses", e);
void incomeSpecs; // income is seeded below
for (const i of incomeSpecs) await api("POST", "/api/business/income", i);

// ---------------------------------------------------------------------------
// 7. Two pending drafts so the approval workflow is visible (nothing is saved
//    until the user clicks Approve).
// ---------------------------------------------------------------------------
await api("POST", "/api/business/actions/propose", { message: "Add expense 1200 supplies for January beans restock", language: "en" });
const draftSale = await raw("POST", "/api/business/actions/propose", { message: "Create a customer draft for Marites Santos, phone 09175551234", language: "en" });

// ---------------------------------------------------------------------------
// 8. Verify
// ---------------------------------------------------------------------------
const overview = await api("GET", "/api/business/overview?preset=this_month");
console.log("Seeded:", {
  customers: Object.keys(customers).length,
  products: Object.keys(products).length,
  services: Object.keys(services).length,
  transactions: Object.keys(transactions).length,
  income: incomeSpecs.length,
  expenses: expenseSpecs.length + (docExpense ? 1 : 0),
  documentExpense: docExpense?.id ?? null,
  draftSaleOk: draftSale.ok,
  thisMonth: overview.summary,
});
