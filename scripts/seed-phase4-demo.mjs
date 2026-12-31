// SOLVIA Phase 4 demo-data seeder (dev only). Replaces the demo Personal Desk records
// with a realistic set of tasks, reminders, expenses, budgets, activities, and generated insights.
// Usage: node scripts/seed-phase4-demo.mjs   (requires npm run dev + demo auth)
// Optional: apply scripts/seed-phase4-demo-document.sql to the local D1 to add the sample bill.
const BASE = process.env.SOLVIA_BASE_URL || "http://localhost:5173";
const headers = { "X-Solvia-Demo": "true", "X-Timezone": "Asia/Manila", "Content-Type": "application/json" };
async function api(method, path, body) {
  const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => null);
  if (!res.ok) console.log("ERR", method, path, res.status, JSON.stringify(json));
  return json;
}
const M = (h) => `2026-12-31T${String(h - 8).padStart(2, "0")}:00:00.000Z`; // Asia/Manila -> UTC

// Clean first
const existing = await api("GET", "/api/personal/tasks?view=all");
for (const t of existing.tasks ?? []) await api("DELETE", `/api/personal/tasks/${t.id}`);
const ex = await api("GET", "/api/personal/expenses");
for (const e of ex.expenses ?? []) await api("DELETE", `/api/personal/expenses/${e.id}`);
const rem = await api("GET", "/api/personal/reminders?view=all");
for (const r of rem.reminders ?? []) await api("DELETE", `/api/personal/reminders/${r.id}`);
const bud = await api("GET", "/api/personal/budgets?status=all");
for (const b of bud.budgets ?? []) await api("DELETE", `/api/personal/budgets/${b.id}`);
const cal = await api("GET", "/api/personal/calendar?from=2026-10-01&to=2027-02-28");
for (const ev of cal.events ?? []) if (ev.kind === "activity") await api("DELETE", `/api/personal/activities/${ev.id}`);
const props = await api("GET", "/api/personal/actions?status=all");
for (const p of props.proposals ?? []) if (p.status === "pending") await api("POST", `/api/personal/actions/${p.id}/cancel`);

// Tasks
const tasks = [
  { title: "Pay Meralco bill", description: "December electricity bill — due before the long weekend.", category: "Bills", priority: "high", status: "pending", dueAt: M(18) },
  { title: "Buy groceries for Media Noche", description: "Ham, pasta, cheese, fruits, and drinks for the family dinner.", category: "Errands", priority: "medium", status: "in_progress", dueAt: M(16) },
  { title: "Submit barangay clearance", description: "Dropped off at the barangay hall.", category: "Errands", priority: "medium", status: "pending", dueAt: "2026-12-29T02:00:00.000Z" },
  { title: "Book dentist appointment", description: "Schedule the 6-month cleaning.", category: "Health", priority: "low", status: "pending", dueAt: "2027-01-08T01:00:00.000Z" },
  { title: "Review December budget", description: "Check which categories went over and adjust January limits.", category: "Finance", priority: "medium", status: "pending", dueAt: "2027-01-02T12:00:00.000Z" },
];
const createdTasks = [];
for (const t of tasks) { const r = await api("POST", "/api/personal/tasks", t); createdTasks.push(r.task); }
// Mark the barangay clearance task completed so it has a completedAt timestamp this week.
await api("PATCH", `/api/personal/tasks/${createdTasks[2].id}`, { status: "completed" });

// Reminders (future, Asia/Manila)
const reminders = [
  { title: "Give monthly allowance to parents", description: "Send via GCash before lunch.", remindAtLocal: "2027-01-01T08:00", timezone: "Asia/Manila", repeatRule: { frequency: "monthly" } },
  { title: "Pay PLDT bill", description: "Fiber plan — account ending 4821.", remindAtLocal: "2027-01-03T09:00", timezone: "Asia/Manila", repeatRule: { frequency: "monthly" } },
  { title: "Dentist appointment", description: "Dr. Reyes at the clinic near the mall.", remindAtLocal: "2027-01-05T14:30", timezone: "Asia/Manila", repeatRule: { frequency: "none" } },
];
for (const r of reminders) await api("POST", "/api/personal/reminders", r);

// Expenses
const expenses = [
  { description: "Groceries at Puregold", amountMinor: 325050, category: "Groceries", paymentMethod: "gcash", transactionDate: "2026-12-28", notes: "Weekly grocery run" },
  { description: "Lunch at Jollibee", amountMinor: 48000, category: "Food", paymentMethod: "cash", transactionDate: "2026-12-31", notes: null },
  { description: "Grab rides to office", amountMinor: 22000, category: "Transportation", paymentMethod: "gcash", transactionDate: "2026-12-30", notes: null },
  { description: "Meralco electricity", amountMinor: 185000, category: "Utilities", paymentMethod: "bank_transfer", transactionDate: "2026-12-26", notes: "November bill" },
  { description: "New running shoes", amountMinor: 129900, category: "Shopping", paymentMethod: "credit_card", transactionDate: "2026-12-27", notes: "Sale price" },
  { description: "Movie night with family", amountMinor: 65000, category: "Entertainment", paymentMethod: "cash", transactionDate: "2026-12-29", notes: null },
  { description: "Pancit and merienda", amountMinor: 35000, category: "Food", paymentMethod: "cash", transactionDate: "2026-12-20", notes: null },
  { description: "Groceries at Landers", amountMinor: 210000, category: "Groceries", paymentMethod: "debit_card", transactionDate: "2026-12-15", notes: null },
  { description: "November groceries", amountMinor: 480000, category: "Groceries", paymentMethod: "gcash", transactionDate: "2026-11-18", notes: null },
  { description: "November utilities", amountMinor: 220000, category: "Utilities", paymentMethod: "bank_transfer", transactionDate: "2026-11-25", notes: null },
  { description: "November dining out", amountMinor: 120000, category: "Food", paymentMethod: "cash", transactionDate: "2026-11-10", notes: null },
  { description: "October groceries", amountMinor: 450000, category: "Groceries", paymentMethod: "gcash", transactionDate: "2026-10-16", notes: null },
  { description: "October utilities", amountMinor: 205000, category: "Utilities", paymentMethod: "bank_transfer", transactionDate: "2026-10-24", notes: null },
  { description: "October transport", amountMinor: 90000, category: "Transportation", paymentMethod: "gcash", transactionDate: "2026-10-08", notes: null },
];
for (const e of expenses) await api("POST", "/api/personal/expenses", e);

// Budgets
await api("POST", "/api/personal/budgets", {
  name: "December 2026 budget",
  periodStart: "2026-12-01",
  periodEnd: "2026-12-31",
  totalLimitMinor: 2000000,
  currency: "PHP",
  categories: [
    { category: "Food", limitMinor: 300000 },
    { category: "Groceries", limitMinor: 600000 },
    { category: "Transportation", limitMinor: 150000 },
    { category: "Utilities", limitMinor: 250000 },
    { category: "Shopping", limitMinor: 100000 },
    { category: "Entertainment", limitMinor: 100000 },
  ],
});
await api("POST", "/api/personal/budgets", {
  name: "January 2027 budget",
  periodStart: "2027-01-01",
  periodEnd: "2027-01-31",
  totalLimitMinor: 2100000,
  currency: "PHP",
  categories: [
    { category: "Food", limitMinor: 350000 },
    { category: "Groceries", limitMinor: 650000 },
    { category: "Utilities", limitMinor: 300000 },
    { category: "Savings", limitMinor: 300000 },
  ],
});

// Activities
const activities = [
  { title: "Family New Year prep", description: "Prepare the Media Noche table and assemble the fruit basket.", category: "Family", location: "Home", allDay: false, startsAtLocal: "2026-12-31T15:00", endsAtLocal: "2026-12-31T17:00", timezone: "Asia/Manila" },
  { title: "Morning run", description: "Easy 5K around the park.", category: "Health", location: "Lakeside park", allDay: false, startsAtLocal: "2027-01-02T06:30", endsAtLocal: "2027-01-02T07:15", timezone: "Asia/Manila" },
  { title: "Dinner with college friends", description: "Catch-up before everyone goes back to work.", category: "Social", location: "BGC", allDay: false, startsAtLocal: "2027-01-04T19:00", endsAtLocal: "2027-01-04T21:00", timezone: "Asia/Manila" },
];
for (const a of activities) await api("POST", "/api/personal/activities", a);

// Generated insights (daily + weekly) for 2026-12-31 in English
const daily = await api("POST", "/api/personal/insights/generate", { kind: "daily", date: "2026-12-31", language: "en", timezone: "Asia/Manila" });
const weekly = await api("POST", "/api/personal/insights/generate", { kind: "weekly", date: "2026-12-31", language: "en", timezone: "Asia/Manila" });
console.log("daily generation:", JSON.stringify(daily?.generation));
console.log("weekly generation:", JSON.stringify(weekly?.generation));
const overview = await api("GET", "/api/personal/overview");
console.log("overview cards:", JSON.stringify(overview.overview.cards));
console.log("upcoming events:", overview.overview.upcomingEvents.length, "| budgets:", overview.overview.budgets.length);
