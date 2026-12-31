// SOLVIA Phase 4 API smoke test (run against a dev server with an EMPTY Personal Desk).
// Usage: node scripts/smoke-phase4-api.mjs
// Requires the local dev server (npm run dev) with DEMO_MODE/X-Solvia-Demo enabled.
const BASE = process.env.SOLVIA_BASE_URL || "http://localhost:5173";
const headers = { "X-Solvia-Demo": "true", "X-Timezone": "Asia/Manila", "Content-Type": "application/json" };
let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}
async function api(method, path, body, hdrs = headers) {
  const res = await fetch(BASE + path, { method, headers: hdrs, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

// 0. Unauthenticated checks
for (const p of ["/api/personal/tasks", "/api/personal/reminders", "/api/personal/expenses", "/api/personal/budgets", "/api/personal/insights/daily", "/api/personal/overview"]) {
  const r = await api("GET", p, undefined, { "Content-Type": "application/json" });
  check(`unauthenticated ${p} -> 401`, r.status === 401, `got ${r.status}`);
}

// 1. Tasks CRUD
const dueIso = "2027-01-05T02:00:00.000Z"; // 10:00 Asia/Manila
let r = await api("POST", "/api/personal/tasks", { title: "Smoke: pay internet bill", description: "PLDT", category: "Bills", priority: "high", status: "pending", dueAt: dueIso });
check("POST task 201", r.status === 201 && r.json?.task?.id, JSON.stringify(r.json));
const taskId = r.json?.task?.id;
if (taskId) {
  r = await api("GET", "/api/personal/tasks?view=all&q=Smoke");
  check("GET tasks finds created", r.status === 200 && r.json.tasks.some((t) => t.id === taskId));
  r = await api("GET", `/api/personal/tasks/${taskId}`);
  check("GET task by id", r.status === 200 && r.json.task.id === taskId);
  r = await api("PATCH", `/api/personal/tasks/${taskId}`, { status: "completed" });
  check("PATCH task -> completed", r.status === 200 && r.json.task.status === "completed");
  r = await api("POST", "/api/personal/tasks", { title: "" });
  check("POST invalid task -> 400/422", r.status === 400 || r.status === 422, `got ${r.status}`);
}

// 2. Reminders CRUD + preferences
r = await api("POST", "/api/personal/reminders", { title: "Smoke: renew ID", description: "Bring receipt", remindAtLocal: "2027-02-10T09:30", timezone: "Asia/Manila", repeatRule: { frequency: "monthly" } });
check("POST reminder 201", r.status === 201 && r.json?.reminder?.id, JSON.stringify(r.json));
const reminderId = r.json?.reminder?.id;
if (reminderId) {
  r = await api("GET", "/api/personal/reminders?view=upcoming&q=Smoke");
  check("GET reminders finds created", r.status === 200 && r.json.reminders.some((x) => x.id === reminderId));
  r = await api("PATCH", `/api/personal/reminders/${reminderId}`, { title: "Smoke: renew ID (updated)", priority: undefined });
  check("PATCH reminder", r.status === 200 && r.json.reminder.title.includes("updated"), JSON.stringify(r.json));
  r = await api("POST", `/api/personal/reminders/${reminderId}/complete`, {});
  check("POST complete reminder", r.status === 200 && r.json.reminder.status === "completed", JSON.stringify(r.json));
  r = await api("GET", "/api/personal/reminders/preferences");
  check("GET reminder preferences", r.status === 200 && r.json.reminderPreferences && r.json.deliveryCapabilities, JSON.stringify(r.json));
  r = await api("PATCH", "/api/personal/reminders/preferences", { inAppEnabled: true, browserEnabled: false, emailEnabled: false });
  check("PATCH reminder preferences", r.status === 200 && r.json.reminderPreferences.inAppEnabled === true, JSON.stringify(r.json));
  r = await api("GET", "/api/personal/reminders/deliveries");
  check("GET reminder deliveries", r.status === 200 && Array.isArray(r.json.deliveries), JSON.stringify(r.json));
}

// 3. Expenses CRUD
r = await api("POST", "/api/personal/expenses", { description: "Smoke: lunch", amountMinor: 25050, category: "Food", paymentMethod: "gcash", transactionDate: "2026-12-31", notes: "Jollibee" });
check("POST expense 201", r.status === 201 && r.json?.expense?.id, JSON.stringify(r.json));
const expenseId = r.json?.expense?.id;
if (expenseId) {
  r = await api("GET", "/api/personal/expenses?month=2026-12&q=Smoke");
  check("GET expenses summary", r.status === 200 && r.json.summary.totalMinor >= 25050 && r.json.expenses.some((e) => e.id === expenseId), JSON.stringify(r.json?.summary));
  r = await api("PATCH", `/api/personal/expenses/${expenseId}`, { amountMinor: 30000, category: "Food" });
  check("PATCH expense", r.status === 200 && r.json.expense.amountMinor === 30000, JSON.stringify(r.json));
}

// 4. Budgets CRUD
r = await api("POST", "/api/personal/budgets", { name: "Smoke: December 2026", periodStart: "2026-12-01", periodEnd: "2026-12-31", totalLimitMinor: 2000000, currency: "PHP", categories: [{ category: "Food", limitMinor: 800000 }, { category: "Transportation", limitMinor: 300000 }] });
check("POST budget 201", r.status === 201 && r.json?.budget?.id, JSON.stringify(r.json));
const budgetId = r.json?.budget?.id;
if (budgetId) {
  r = await api("GET", "/api/personal/budgets?includeTrends=true");
  check("GET budgets + trends", r.status === 200 && r.json.budgets.some((b) => b.id === budgetId) && r.json.trends?.length === 6, JSON.stringify(r.json?.trends?.length));
  const b = r.json.budgets.find((x) => x.id === budgetId);
  check("budget progress computed from recorded expense", b?.progress?.totalSpentMinor === 30000 && b?.progress?.categories?.find((c) => c.category === "Food")?.spentMinor === 30000, JSON.stringify(b?.progress));
  r = await api("PATCH", `/api/personal/budgets/${budgetId}`, { name: "Smoke: December 2026 (edited)", totalLimitMinor: 2500000, categories: [{ category: "Food", limitMinor: 800000 }] });
  check("PATCH budget", r.status === 200 && r.json.budget.name.includes("edited"), JSON.stringify(r.json));
}

// 5. Calendar activities
r = await api("POST", "/api/personal/activities", { title: "Smoke: dentist", description: "Checkup", category: "Health", location: "Clinic", allDay: false, startsAtLocal: "2027-01-03T14:00", endsAtLocal: "2027-01-03T15:00", timezone: "Asia/Manila" });
check("POST activity 201", r.status === 201 && r.json?.activity?.id, JSON.stringify(r.json));
const activityId = r.json?.activity?.id;
if (activityId) {
  r = await api("GET", "/api/personal/calendar?from=2027-01-01&to=2027-01-07");
  check("GET calendar contains activity + task", r.status === 200 && r.json.events.some((e) => e.kind === "activity" && e.id === activityId), JSON.stringify(r.json));
  r = await api("PATCH", `/api/personal/activities/${activityId}`, { title: "Smoke: dentist (moved)", startsAtLocal: "2027-01-03T15:00", endsAtLocal: "2027-01-03T16:00", timezone: "Asia/Manila" });
  check("PATCH activity", r.status === 200 && r.json.activity.title.includes("moved"), JSON.stringify(r.json));
  r = await api("DELETE", `/api/personal/activities/${activityId}`);
  check("DELETE activity", r.status === 200 || r.status === 204, `got ${r.status}`);
}

// 6. AI actions (deterministic proposal -> approval)
r = await api("POST", "/api/personal/actions/propose", { message: "Remind me to pay the Meralco bill bukas ng 9 AM", language: "auto", timezone: "Asia/Manila" });
check("propose reminder -> 201 proposal", r.status === 201 && r.json.type === "proposal" && r.json.proposal.toolName === "create_personal_reminder", JSON.stringify(r.json).slice(0, 300));
const propReminder = r.json?.proposal;
if (propReminder) {
  r = await api("POST", `/api/personal/actions/${propReminder.id}/approve`, {});
  check("approve reminder proposal", r.status === 200 && r.json.resource?.type === "reminder", JSON.stringify(r.json).slice(0, 300));
  const createdReminderId = r.json?.resource?.id;
  r = await api("POST", `/api/personal/actions/${propReminder.id}/approve`, {});
  check("re-approve -> 409", r.status === 409, `got ${r.status}`);
  if (createdReminderId) await api("DELETE", `/api/personal/reminders/${createdReminderId}`);
}
r = await api("POST", "/api/personal/actions/propose", { message: "Add task to call the barangay next week", language: "auto", timezone: "Asia/Manila" });
check("propose ambiguous task date -> clarification", r.status === 200 && r.json.type === "clarification", JSON.stringify(r.json).slice(0, 300));
r = await api("POST", "/api/personal/actions/propose", { message: "Add task bukas: magbayad ng tubig, high priority", language: "auto", timezone: "Asia/Manila" });
check("propose task (fil/taglish) -> 201", r.status === 201 && r.json.type === "proposal" && r.json.proposal.toolName === "create_personal_task", JSON.stringify(r.json).slice(0, 300));
if (r.json?.proposal) {
  r = await api("POST", `/api/personal/actions/${r.json.proposal.id}/approve`, {});
  check("approve task proposal", r.status === 200 && r.json.resource?.type === "task", JSON.stringify(r.json).slice(0, 300));
  if (r.json?.resource?.id) await api("DELETE", `/api/personal/tasks/${r.json.resource.id}`);
}
r = await api("POST", "/api/personal/actions/propose", { message: "Gastos ko kahapon 350 sa lunch", language: "auto", timezone: "Asia/Manila" });
check("propose expense -> 201", r.status === 201 && r.json.type === "proposal" && r.json.proposal.toolName === "create_personal_expense", JSON.stringify(r.json).slice(0, 300));
if (r.json?.proposal) {
  r = await api("POST", `/api/personal/actions/${r.json.proposal.id}/cancel`, {});
  check("cancel proposal", r.status === 200 && r.json.proposal.status === "cancelled", JSON.stringify(r.json));
}
r = await api("GET", "/api/personal/actions");
check("GET proposals list", r.status === 200 && Array.isArray(r.json.proposals), JSON.stringify(r.json).slice(0, 200));

// 7. Documents
r = await api("GET", "/api/personal/documents");
check("GET personal documents", r.status === 200 && Array.isArray(r.json.documents), JSON.stringify(r.json).slice(0, 200));
console.log("personal documents count:", r.json?.documents?.length ?? 0);

// 8. Insights
r = await api("GET", "/api/personal/insights/daily?date=2026-12-31&language=en");
check("GET daily insight (records_only)", r.status === 200 && r.json.insight.kind === "daily" && r.json.insight.generated === false, JSON.stringify(r.json).slice(0, 300));
r = await api("GET", "/api/personal/insights/weekly?date=2026-12-31&language=fil");
check("GET weekly insight", r.status === 200 && r.json.insight.kind === "weekly" && r.json.insight.periodStart <= "2026-12-31" && r.json.insight.periodEnd >= "2026-12-31", JSON.stringify(r.json).slice(0, 300));
r = await api("POST", "/api/personal/insights/generate", { kind: "daily", date: "2026-12-31", language: "en", timezone: "Asia/Manila" });
check("POST generate daily insight 201", r.status === 201 && r.json.insight?.generated === true && r.json.generation, JSON.stringify(r.json).slice(0, 400));
console.log("generation:", JSON.stringify(r.json?.generation));
r = await api("GET", "/api/personal/insights/daily?date=2026-12-31&language=en");
check("GET daily insight now generated", r.status === 200 && r.json.insight.generated === true && r.json.insight.generationCount >= 1, JSON.stringify(r.json).slice(0, 300));
r = await api("POST", "/api/personal/insights/generate", { kind: "daily", date: "2026-12-31", language: "en", timezone: "Asia/Manila" });
check("regenerate increments generationCount", r.status === 201 && r.json.insight.generationCount >= 2, JSON.stringify(r.json?.insight?.generationCount));

// 9. Overview
r = await api("GET", "/api/personal/overview");
check("GET overview reflects records", r.status === 200 && r.json.overview.cards.monthlyExpenses.totalMinor >= 30000 && r.json.overview.budgets.some((b) => b.id === budgetId), JSON.stringify(r.json.overview.cards));

// Cleanup main entities
if (taskId) { r = await api("DELETE", `/api/personal/tasks/${taskId}`); check("DELETE task", r.status === 200 || r.status === 204, `got ${r.status}`); }
if (reminderId) { r = await api("DELETE", `/api/personal/reminders/${reminderId}`); check("DELETE reminder", r.status === 200 || r.status === 204, `got ${r.status}`); }
if (expenseId) { r = await api("DELETE", `/api/personal/expenses/${expenseId}`); check("DELETE expense", r.status === 200 || r.status === 204, `got ${r.status}`); }
if (budgetId) { r = await api("DELETE", `/api/personal/budgets/${budgetId}`); check("DELETE budget", r.status === 200 || r.status === 204, `got ${r.status}`); }

console.log(`\nRESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
