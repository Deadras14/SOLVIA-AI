import { describe, expect, it, vi } from "vitest";
import { runAIService } from "@/lib/ai/ai-service";
import { detectHighStakesDomain, redactPIIForAI } from "@/lib/security/sanitize";

describe("SOLVIA AI Service (Workers AI Adapter & Demo Provider)", () => {
  it("drafts a proposed business sale requiring confirmation in Demo Mode", async () => {
    const res = await runAIService({
      workspaceId: "00000000-0000-4000-8000-000000000012",
      workspaceType: "business",
      language: "en",
      message: "I sold 8 drinks for 85 pesos each.",
    });

    expect(res.isDemo).toBe(true);
    expect(res.workspaceType).toBe("business");
    expect(res.proposedAction?.kind).toBe("create_business_sale");
    if (res.proposedAction?.kind === "create_business_sale") {
      expect(res.proposedAction.quantity).toBe(8);
      expect(res.proposedAction.unitPrice).toBe(85);
      expect(res.proposedAction.totalAmount).toBe(680);
    }
  });

  it("uses Cloudflare Workers AI adapter when AI_PROVIDER=workers_ai and binding is present", async () => {
    const mockAiRun = vi.fn().mockResolvedValue({
      response: "Here is your organized weekly checklist from Workers AI.",
    });

    const res = await runAIService(
      {
        workspaceId: "00000000-0000-4000-8000-000000000011",
        workspaceType: "personal",
        language: "en",
        message: "Help me organize my weekly tasks.",
      },
      {
        providerId: "workers_ai",
        model: "@cf/meta/llama-3.1-8b-instruct",
        workersAiBinding: { run: mockAiRun },
      }
    );

    expect(mockAiRun).toHaveBeenCalledTimes(1);
    expect(mockAiRun).toHaveBeenCalledWith(
      "@cf/meta/llama-3.1-8b-instruct",
      expect.objectContaining({ messages: expect.any(Array) })
    );
    expect(res.isDemo).toBe(false);
    expect(res.providerLabel).toContain("Cloudflare Workers AI");
  });

  it("enforces workspace isolation: personal workspace never proposes business sales", async () => {
    const res = await runAIService({
      workspaceId: "00000000-0000-4000-8000-000000000011",
      workspaceType: "personal",
      language: "en",
      message: "I sold 8 drinks for 85 pesos each.",
    });

    expect(res.workspaceType).toBe("personal");
    expect(res.proposedAction).toBeUndefined();
  });

  it("supports Filipino and Taglish prompts", async () => {
    const res = await runAIService({
      workspaceId: "00000000-0000-4000-8000-000000000012",
      workspaceType: "business",
      language: "taglish",
      message: "Nabenta ko 5 iced coffee at 95 each",
    });

    expect(res.language).toBe("taglish");
    expect(res.proposedAction?.kind).toBe("create_business_sale");
  });

  it("attaches a non-professional disclaimer for BIR / tax questions", async () => {
    const res = await runAIService({
      workspaceId: "00000000-0000-4000-8000-000000000012",
      workspaceType: "business",
      language: "en",
      message: "Can you file my BIR percentage tax return?",
    });

    expect(res.disclaimer).toBeTruthy();
    expect(res.disclaimer?.toLowerCase()).toContain("bir");
  });

  it("redacts emails and Philippine phone numbers before AI inference", () => {
    const cleaned = redactPIIForAI(
      "Contact maria@example.com or 09171234567 about the order."
    );
    expect(cleaned).not.toContain("maria@example.com");
    expect(cleaned).not.toContain("09171234567");
    expect(detectHighStakesDomain("What dosage of medicine for chest pain?")).toBeTruthy();
  });
});
