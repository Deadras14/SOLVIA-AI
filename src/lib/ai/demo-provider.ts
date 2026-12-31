import type { AIProvider, AIRequest, AIResponse } from "./ai-types";
import type { LanguageCode, ProposedAIAction } from "@/types/domain";
import { estimateTokens } from "./ai-usage";
import { detectHighStakesDomain } from "@/lib/security/sanitize";
import { formatPhp, todayIsoDate } from "@/lib/utilities/format";

function detectLanguageHint(message: string, fallback: LanguageCode): LanguageCode {
  const lower = message.toLowerCase();
  const hasFilipino =
    /\b(ako|ko|ang|mga|sa|ng|naman|po|benta|nabenta|gastos|tulong|paki|ayusin|bukas|linggo|magkano|bayad|tindahan)\b/.test(
      lower
    );
  const hasEnglish =
    /\b(sold|each|coffee|iced|expense|task|summary|organize|checklist|drinks|pesos|weekly|document|help|remind|inventory|sales|for|with)\b/.test(
      lower
    );

  if (hasFilipino && hasEnglish) return "taglish";
  if (hasFilipino && !hasEnglish) return fallback === "taglish" ? "taglish" : "fil";
  return fallback;
}

function parseBusinessSale(message: string): ProposedAIAction | undefined {
  // Matches e.g. "I sold 8 drinks for 85 pesos each" or "Nabenta ko 10 iced coffee at 95 each"
  const match = message.match(
    /(?:sold|benta|nabenta|bentahan)[^0-9]*(\d+)\s+([a-zA-Z0-9\s-]+?)\s+(?:for|at|na|@|worth)\s*(?:php|₱|p)?\s*(\d+(?:\.\d{1,2})?)/i
  );
  if (!match) return undefined;

  const quantity = Number(match[1]);
  const product = match[2].trim().replace(/\s+/g, " ");
  const unitPrice = Number(match[3]);
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice) || quantity <= 0) {
    return undefined;
  }

  return {
    kind: "create_business_sale",
    workspaceType: "business",
    product: product.charAt(0).toUpperCase() + product.slice(1),
    quantity,
    unitPrice,
    totalAmount: Number((quantity * unitPrice).toFixed(2)),
    transactionDate: todayIsoDate(),
    notes: "Drafted by SOLVIA Demo AI — confirm before saving.",
  };
}

function parseBusinessExpense(message: string): ProposedAIAction | undefined {
  const match = message.match(
    /(?:spent|paid|expense|gastos|bumili|binili)[^0-9]*(?:php|₱|p)?\s*(\d+(?:\.\d{1,2})?)\s+(?:for|on|sa|para sa)\s+(.+)/i
  );
  if (!match) return undefined;

  const amount = Number(match[1]);
  const description = match[2].trim().replace(/[.?!]+$/, "");
  if (!Number.isFinite(amount) || amount <= 0) return undefined;

  return {
    kind: "create_business_expense",
    workspaceType: "business",
    description: description.charAt(0).toUpperCase() + description.slice(1),
    amount,
    category: "Supplies & Operations",
    transactionDate: todayIsoDate(),
    notes: "Drafted by SOLVIA Demo AI — confirm before saving.",
  };
}

function parsePersonalExpense(message: string): ProposedAIAction | undefined {
  const match = message.match(
    /(?:spent|paid|gastos|nagbayad)[^0-9]*(?:php|₱|p)?\s*(\d+(?:\.\d{1,2})?)\s+(?:for|on|sa)\s+(.+)/i
  );
  if (!match) return undefined;

  const amount = Number(match[1]);
  const description = match[2].trim().replace(/[.?!]+$/, "");
  if (!Number.isFinite(amount) || amount <= 0) return undefined;

  return {
    kind: "create_personal_expense",
    workspaceType: "personal",
    description: description.charAt(0).toUpperCase() + description.slice(1),
    amount,
    category: "Everyday Living",
    expenseDate: todayIsoDate(),
  };
}

function parsePersonalTask(message: string): ProposedAIAction | undefined {
  const match = message.match(
    /(?:add task|create task|remind me to|todo|task:|gawin ko|ilista)\s+(.+)/i
  );
  if (!match) return undefined;

  const title = match[1].trim().replace(/[.?!]+$/, "");
  if (!title) return undefined;

  return {
    kind: "create_personal_task",
    workspaceType: "personal",
    title: title.charAt(0).toUpperCase() + title.slice(1),
    priority: "medium",
    dueDate: todayIsoDate(),
  };
}

export const demoAIProvider: AIProvider = {
  id: "demo",
  label: "Demo AI Provider (Simulated — No Live API Key Configured)",
  isDemo: true,

  async generate(request: AIRequest): Promise<AIResponse> {
    const start = Date.now();
    const effectiveLang = detectLanguageHint(request.message, request.language);
    const disclaimer = detectHighStakesDomain(request.message) ?? undefined;
    const lower = request.message.toLowerCase();

    let proposedAction: ProposedAIAction | undefined;
    let reply = "";

    if (request.workspaceType === "business") {
      proposedAction = parseBusinessSale(request.message) ?? parseBusinessExpense(request.message);

      if (proposedAction?.kind === "create_business_sale") {
        const total = formatPhp(proposedAction.totalAmount);
        reply =
          effectiveLang === "fil"
            ? `[Demo AI] Inihanda ko ang draft na sales record para sa ${proposedAction.quantity} × ${proposedAction.product} (${formatPhp(proposedAction.unitPrice)} bawat isa, kabuuan: ${total}). Pakisuri at kumpirmahin bago ito i-save sa Business Desk.`
            : effectiveLang === "taglish"
            ? `[Demo AI] Na-draft ko na ang sales transaction mo: ${proposedAction.quantity} × ${proposedAction.product} at ${formatPhp(proposedAction.unitPrice)} each (Total: ${total}). Paki-review muna at i-Confirm bago ma-save.`
            : `[Demo AI] I prepared a proposed sales transaction for ${proposedAction.quantity} × ${proposedAction.product} at ${formatPhp(proposedAction.unitPrice)} each (Total: ${total}). Please review and confirm, edit, or cancel before saving to your Business Desk.`;
      } else if (proposedAction?.kind === "create_business_expense") {
        reply =
          effectiveLang === "fil"
            ? `[Demo AI] Inihanda ko ang draft na gastos: ${proposedAction.description} (${formatPhp(proposedAction.amount)}). Kumpirmahin muna bago ito idagdag sa Business Expenses.`
            : `[Demo AI] I prepared a proposed business expense for "${proposedAction.description}" (${formatPhp(proposedAction.amount)}). Please confirm or edit before saving.`;
      } else if (lower.includes("inventory") || lower.includes("stock") || lower.includes("paninda")) {
        reply =
          effectiveLang === "fil"
            ? "[Demo AI] Sa Business Desk, maaari mong tingnan ang iyong Inventory page para makita ang mga produktong mababa na ang stock. Paalala: simulated response ito dahil nasa Demo Mode ang AI."
            : "[Demo AI] Based on your Business Desk workflow, check the Inventory tab to review items below your low-stock threshold and prioritize restocking fast-moving items first. Note: This is a simulated Phase 0 response.";
      } else {
        reply =
          effectiveLang === "fil"
            ? "[Demo AI — Business Desk] Naiintindihan ko ang iyong mensahe. Subukan halimbawa: \"I sold 8 drinks for 85 pesos each\" o \"Spent 450 for ice and cups\" para makita kung paano gumagawa ang SOLVIA ng draft na kailangan muna ng kumpirmasyon mo. Ang Business Desk ay nakahiwalay sa Personal Desk."
            : effectiveLang === "taglish"
            ? "[Demo AI — Business Desk] Ready akong tumulong sa business records mo! Try typing \"I sold 8 drinks for 85 pesos each\" or \"Spent 450 for packaging supplies\" para makita ang Confirm/Edit/Cancel flow. Hiwalay ang Business Desk sa Personal Desk data mo."
            : "[Demo AI — Business Desk] I can help you draft sales entries, log operating expenses, or organize daily business notes. Try: \"I sold 8 drinks for 85 pesos each\" to test the confirmation workflow. Note: No live AI model is connected yet; this is a clearly labeled Demo AI response.";
      }
    } else {
      proposedAction = parsePersonalExpense(request.message) ?? parsePersonalTask(request.message);

      if (proposedAction?.kind === "create_personal_expense") {
        reply =
          effectiveLang === "fil"
            ? `[Demo AI] Inihanda ko ang personal expense draft: ${proposedAction.description} (${formatPhp(proposedAction.amount)}). Paki-kumpirma bago i-save.`
            : `[Demo AI] I drafted a personal expense record for "${proposedAction.description}" (${formatPhp(proposedAction.amount)}). Please confirm, edit, or cancel before saving.`;
      } else if (proposedAction?.kind === "create_personal_task") {
        reply =
          effectiveLang === "fil"
            ? `[Demo AI] Inihanda ko ang task draft: "${proposedAction.title}". Kumpirmahin kung gusto mong idagdag ito sa My Tasks.`
            : `[Demo AI] I drafted a personal task: "${proposedAction.title}". Confirm or edit below to add it to My Tasks.`;
      } else if (lower.includes("weekly") || lower.includes("checklist") || lower.includes("organize")) {
        reply =
          effectiveLang === "fil"
            ? "[Demo AI — Personal Desk] Narito ang iminungkahing lingguhang checklist:\n1. Unahin ang mga bayarin at deadlines ngayong linggo.\n2. I-group ang errands sa isang araw para tipid sa oras.\n3. Maglaan ng 15 minuto sa katapusan ng linggo para i-review ang personal expenses.\n(Paalala: Demo AI ito at nakahiwalay sa Business Desk.)"
            : effectiveLang === "taglish"
            ? "[Demo AI — Personal Desk] Eto ang suggested weekly plan mo:\n1. I-prioritize muna ang top 3 high-priority tasks at due bills.\n2. Pagsama-samahin ang groceries at errands sa isang trip.\n3. Mag-set ng 15-minute Sunday reset para i-check ang expenses at reminders.\n(Note: Simulated Demo AI response ito.)"
            : "[Demo AI — Personal Desk] Here is a structured starting checklist for your week:\n1. Review high-priority tasks and upcoming bill due dates.\n2. Batch errands and document follow-ups into one focused block.\n3. Schedule a 15-minute Sunday review of your personal expenses.\n\nTip: You can also type \"Add task Pay Meralco bill before Friday\" or \"Spent 320 for groceries\" to test the confirmation card. (Simulated Demo AI response.)";
      } else if (lower.includes("document") || lower.includes("summarize")) {
        reply =
          "[Demo AI — Personal Desk] To inspect a document, upload a PDF or image in the Documents tab. In Phase 0 Demo Mode, SOLVIA displays clearly labeled sample extraction previews so you can test the workflow before live OCR is connected.";
      } else {
        reply =
          effectiveLang === "fil"
            ? "[Demo AI — Personal Desk] Handa akong tumulong sa mga gawain, paalala, dokumento, at personal na gastos mo. Subukan: \"Help me organize my weekly tasks\" o \"Add task Magbayad ng kuryente\"."
            : "[Demo AI — Personal Desk] I can help you organize tasks, categorize personal expenses, and prepare checklists. Try asking \"Help me organize my weekly tasks\" or \"Spent 250 for lunch\" to test the confirmation flow. (Simulated Demo AI — strictly isolated from Business Desk.)";
      }
    }

    const inputTokens = estimateTokens(request.message);
    const outputTokens = estimateTokens(reply);

    return {
      reply,
      language: effectiveLang,
      workspaceType: request.workspaceType,
      proposedAction,
      disclaimer,
      isDemo: true,
      providerLabel: this.label,
      usage: {
        provider: this.id,
        model: "solvia-demo-v1",
        inputTokens,
        outputTokens,
        estimatedCostUsd: 0,
        latencyMs: Date.now() - start,
        isDemo: true,
      },
    };
  },
};
