import type { LanguageCode, WorkspaceType } from "@/types/domain";
import type { StructuredAIOutput } from "../ai-validation";
import { validateStructuredAIOutput } from "../ai-validation";
import { detectMessageLanguage } from "../ai-language";
import { detectHighStakesDomain } from "@/lib/security/sanitize";
import { estimateTokens } from "../ai-usage";

export interface ProviderGenerateInput {
  modelId: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  workspaceType: WorkspaceType;
  workspaceName: string;
  language: LanguageCode;
  maxOutputTokens: number;
  signal?: AbortSignal;
}

export interface ProviderUsageMetadata {
  provider: "mock" | "workers_ai";
  modelId: string;
  inputTokens: number | null;
  outputTokens: number | null;
  neuronUsage: number | null;
  estimatedCostUsd: number | null;
  latencyMs: number;
  isDemo: boolean;
}

export interface ProviderGenerateOutput {
  content: string;
  language: LanguageCode;
  structured?: StructuredAIOutput;
  disclaimer?: string;
  usage: ProviderUsageMetadata;
}

export interface Phase2AIProvider {
  readonly id: "mock" | "workers_ai";
  readonly label: string;
  readonly isDemo: boolean;
  generateResponse(input: ProviderGenerateInput): Promise<ProviderGenerateOutput>;
  streamResponse(
    input: ProviderGenerateInput,
    onToken: (token: string) => void
  ): Promise<ProviderGenerateOutput>;
  generateStructuredOutput(input: ProviderGenerateInput): Promise<StructuredAIOutput>;
  validateProviderConnection(): Promise<{ ok: boolean; details: string }>;
  getUsageMetadata(
    modelId: string,
    inputTokens: number | null,
    outputTokens: number | null,
    latencyMs: number
  ): ProviderUsageMetadata;
}

function buildMockReply(
  userMessage: string,
  workspaceType: WorkspaceType,
  workspaceName: string,
  language: LanguageCode
): { content: string; structured?: StructuredAIOutput } {
  const lower = userMessage.toLowerCase();

  // Plan / schedule / week / checklist triggers -> return structured plan or checklist!
  if (
    /\b(week|schedule|plan|checklist|linggo|gawain|organize|ayusin|aayusin|operations)\b/.test(
      lower
    )
  ) {
    if (workspaceType === "business") {
      const content =
        language === "fil"
          ? `Narito ang praktikal na plano para maayos ang operasyon ng ${workspaceName}:\n\n1. Simulan ang araw sa 10-minutong inventory at cash-box check.\n2. I-group ang mga order at customer inquiries sa fixed time blocks.\n3. I-record ang benta at gastos sa katapusan ng bawat araw.\n4. Maglaan ng lingguhang review para makita ang mabentang produkto at kailangang i-restock.`
          : language === "taglish"
          ? `Sure! Let's organize your business tasks for ${workspaceName} para mas smooth ang flow this week:\n\n1. Group urgent supplier orders and customer follow-ups by priority.\n2. Set a daily 15-minute routine para i-log ang sales at expenses.\n3. Check low-stock items every afternoon bago magsara.\n4. Review your weekly summary every Sunday.`
          : `Here is a practical plan to organize daily operations for ${workspaceName}:\n\n1. Start each day with a quick 10-minute stock and opening checklist.\n2. Batch customer messages and order fulfillment into focused blocks.\n3. Log sales and operating expenses consistently before closing.\n4. Review your weekly recorded summary to spot fast-moving items and restock needs.`;

      const structured = validateStructuredAIOutput({
        response_type: "plan",
        message: content,
        language,
        suggested_actions: ["Review weekly plan", "Adjust steps for your shop hours"],
        requires_confirmation: false,
        plan: {
          title:
            language === "fil"
              ? `Lingguhang Plano — ${workspaceName}`
              : `Weekly Operations Plan — ${workspaceName}`,
          goal: "Keep daily business tasks, orders, and stock checks organized.",
          steps: [
            "Complete 10-minute opening stock and readiness check",
            "Group customer inquiries and order prep into focused blocks",
            "Record daily sales and operating expenses before closing",
            "Review weekly summary and restock priorities",
          ],
          estimated_duration: "15–20 mins/day",
        },
      });
      return { content, structured };
    }

    // Personal Desk
    const content =
      language === "fil"
        ? `Pwede nating ayusin ang mga gawain mo ngayong linggo sa simpleng paraan:\n\n1. Ilista muna ang 3 pinaka-importanteng gawain at deadlines.\n2. Pagsama-samahin ang errands at bayarin sa iisang araw para tipid sa oras.\n3. Maglaan ng 15 minuto gabi-gabi para ihanda ang checklist kinabukasan.\n4. I-review ang personal expenses sa katapusan ng linggo.`
        : language === "taglish"
        ? `Sure! Let's organize your tasks this week para mas manageable:\n\n1. Group your tasks by priority and due date.\n2. Unahin ang urgent bills at deadlines sa unang dalawang araw.\n3. Batch errands and groceries into one trip.\n4. Do a quick 15-minute Sunday reset for next week's checklist.`
        : `Let's organize your week into a clear, manageable routine:\n\n1. Identify your top 3 priorities and upcoming deadlines first.\n2. Group similar errands and bill payments into one focused block.\n3. Keep a short daily checklist of 3–5 realistic items.\n4. Set aside 15 minutes on Sunday to review expenses and plan the next week.`;

    const structured = validateStructuredAIOutput({
      response_type: "plan",
      message: content,
      language,
      suggested_actions: ["Review proposed plan", "Customize for your schedule"],
      requires_confirmation: false,
      plan: {
        title:
          language === "fil"
            ? "Iminungkahing Lingguhang Plano"
            : "Proposed Weekly Schedule Plan",
        goal: "Organize urgent tasks, deadlines, and everyday responsibilities.",
        steps: [
          "Organize urgent tasks and upcoming bill deadlines",
          "Group similar errands and household activities",
          "Keep a focused 3-item daily checklist",
          "Review weekly expenses and prepare next week's schedule",
        ],
        estimated_duration: "15 mins setup",
      },
    });
    return { content, structured };
  }

  // Marketing / customer message (Business)
  if (workspaceType === "business" && /\b(marketing|promo|customer|message|post|sell|shop)\b/.test(lower)) {
    const content =
      language === "fil"
        ? `Narito ang mga praktikal na marketing ideas para sa ${workspaceName}:\n\n1. Gumawa ng maikling "behind-the-scenes" video sa Facebook Reels o TikTok.\n2. Mag-alok ng bundle promo para sa mga suki o group orders.\n3. Mag-post ng malinaw na presyo, oras ng bukas, at paraan ng pag-order.\n4. Magpadala ng magalang na thank-you message pagkatapos ng bawat order.`
        : language === "taglish"
        ? `Eto ang practical marketing ideas para sa ${workspaceName}:\n\n1. Post short Reels/TikTok clips showing how you prepare your bestsellers.\n2. Create a "Barkada / Office Bundle" promo para tumaas ang average order.\n3. Pin your menu, prices, and order instructions sa Facebook page mo.\n4. Follow up politely with repeat customers when you launch new items.`
        : `Here are practical marketing ideas tailored for a small Philippine business like ${workspaceName}:\n\n1. Share short Facebook Reels or TikTok clips featuring your bestsellers.\n2. Offer a simple bundle deal (e.g., Buy 3 or Office Pantry Pack) to lift order size.\n3. Keep your menu, prices, and ordering steps pinned clearly on your page.\n4. Send a warm thank-you message after fulfillment to encourage repeat orders.`;

    const structured = validateStructuredAIOutput({
      response_type: "checklist",
      message: content,
      language,
      suggested_actions: ["Draft a customer announcement", "Create a promo checklist"],
      requires_confirmation: false,
      checklist: {
        title: `Marketing Starter Checklist — ${workspaceName}`,
        description: "Low-cost actions you can run this week.",
        items: [
          "Pin updated prices and ordering instructions",
          "Record one 20-second bestseller clip",
          "Prepare one simple bundle offer",
          "Draft a friendly thank-you reply template",
        ],
      },
    });
    return { content, structured };
  }

  // Expenses / budget
  if (/\b(expense|expenses|gastos|budget|pera)\b/.test(lower)) {
    const content =
      language === "fil"
        ? "Pwede nating ayusin ang expenses mo by category para mas madaling makita kung saan napupunta ang pera mo.\n\n1. Ihiwalay ang mga pangunahing gastos (pagkain/ingredients, utilities, transport).\n2. I-record ang petsa, halaga (PHP), at maikling note.\n3. I-review linggo-linggo para makita kung aling kategorya ang pinakamalaki."
        : language === "taglish"
        ? "Pwede nating ayusin ang expenses mo by category para mas madaling makita kung saan napupunta ang pera mo:\n\n1. Group spending into 4–5 clear categories.\n2. Log the date and exact PHP amount habang fresh pa.\n3. Review your weekly totals to spot unnecessary spending."
        : "Let's organize your expenses into clear categories so you can easily see where your money goes:\n\n1. Group spending into 4–5 simple categories (e.g., Essentials, Utilities, Transport, Supplies).\n2. Record the date, PHP amount, and a brief note while it is fresh.\n3. Review your totals weekly to adjust your budget.";

    return { content };
  }

  // Default helpful multilingual response
  const content =
    language === "fil"
      ? `Naiintindihan ko ang tanong mo sa ${workspaceName}. Sabihin lang kung gusto mong gumawa ng checklist, magplano ng linggo, magsulat ng mensahe, o magpaliwanag ng isang dokumento o konsepto sa simpleng salita.`
      : language === "taglish"
      ? `Got it! Handa akong tumulong sa ${workspaceName}. Sabihin mo lang kung gusto mong gumawa ng plan, checklist, customer message, o mag-organize ng expenses.`
      : `I'm here to help with ${workspaceName}. Tell me what you're working on — whether it's planning your week, creating a checklist, drafting a message, or breaking down a topic into simple steps.`;

  return { content };
}

export class MockAIProvider implements Phase2AIProvider {
  readonly id = "mock" as const;
  readonly label = "DEMO MODE (Mock AI Provider)";
  readonly isDemo = true;

  getUsageMetadata(
    modelId: string,
    inputTokens: number | null,
    outputTokens: number | null,
    latencyMs: number
  ): ProviderUsageMetadata {
    return {
      provider: "mock",
      modelId: `${modelId} (mock)`,
      inputTokens,
      outputTokens,
      neuronUsage: null,
      estimatedCostUsd: 0,
      latencyMs,
      isDemo: true,
    };
  }

  async validateProviderConnection() {
    return {
      ok: true,
      details: "Mock AI Provider active (DEMO MODE — no live Cloudflare AI calls).",
    };
  }

  async generateResponse(input: ProviderGenerateInput): Promise<ProviderGenerateOutput> {
    const start = Date.now();
    const lastUser =
      [...input.messages].reverse().find((m) => m.role === "user")?.content || "";
    const lang = detectMessageLanguage(lastUser, "auto", input.language);
    const disclaimer = detectHighStakesDomain(lastUser) ?? undefined;
    const { content, structured } = buildMockReply(
      lastUser,
      input.workspaceType,
      input.workspaceName,
      lang
    );

    const inputTokens = estimateTokens(input.messages.map((m) => m.content).join(" "));
    const outputTokens = estimateTokens(content);

    return {
      content,
      language: lang,
      structured,
      disclaimer,
      usage: this.getUsageMetadata(
        input.modelId,
        inputTokens,
        outputTokens,
        Date.now() - start
      ),
    };
  }

  async streamResponse(
    input: ProviderGenerateInput,
    onToken: (token: string) => void
  ): Promise<ProviderGenerateOutput> {
    const result = await this.generateResponse(input);
    // Stream word-by-word deterministically so SSE streaming UX works identically to live mode
    const words = result.content.split(/(\s+)/);
    for (const chunk of words) {
      if (input.signal?.aborted) {
        break;
      }
      onToken(chunk);
    }
    return result;
  }

  async generateStructuredOutput(
    input: ProviderGenerateInput
  ): Promise<StructuredAIOutput> {
    const res = await this.generateResponse(input);
    if (res.structured) return res.structured;
    return validateStructuredAIOutput({
      response_type: "text",
      message: res.content,
      language: res.language,
      suggested_actions: [],
      requires_confirmation: false,
    });
  }
}
