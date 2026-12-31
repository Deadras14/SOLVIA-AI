import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Edit3,
  FlaskConical,
  MessageSquare,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StructuredResponseCard } from "@/components/assistant/structured-response-card";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import type { StructuredAIOutput } from "@/lib/ai/ai-validation";
import type { RequestedLanguage } from "@/lib/ai/ai-language";
import { getLanguageLabel } from "@/lib/ai/ai-language";
import { cn } from "@/lib/utilities/cn";

interface ConversationRow {
  id: string;
  workspaceId: string;
  title: string;
  language: string;
  modelId?: string | null;
  updatedAt: string;
}

interface MessageRow {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "pending" | "streaming" | "completed" | "failed" | "cancelled";
  language?: string;
  modelId?: string | null;
  feedback?: "up" | "down" | null;
  structuredPayload?: StructuredAIOutput | null;
  isDemoResponse?: boolean;
}

const PERSONAL_SUGGESTIONS = [
  "Help me organize my week.",
  "Create a daily checklist.",
  "Explain something in simple language.",
  "Help me plan my expenses.",
];

const BUSINESS_SUGGESTIONS = [
  "Give me marketing ideas.",
  "Help me write a customer message.",
  "Create a business checklist.",
  "Help me organize my business.",
];

/**
 * Safe lightweight Markdown renderer for assistant replies (no dangerouslySetInnerHTML).
 */
function FormattedMessage({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
        return (
          <p key={i} className="break-words">
            {parts.map((part, j) => {
              if (part.startsWith("**") && part.endsWith("**")) {
                return <strong key={j}>{part.slice(2, -2)}</strong>;
              }
              if (part.startsWith("*") && part.endsWith("*")) {
                return (
                  <em key={j} className="text-slate-500">
                    {part.slice(1, -1)}
                  </em>
                );
              }
              if (part.startsWith("`") && part.endsWith("`")) {
                return (
                  <code
                    key={j}
                    className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs text-[#0f294a]"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={j}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export default function AssistantPage() {
  const { activeWorkspace } = useWorkspace();

  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [language, setLanguage] = useState<RequestedLanguage>("auto");
  const [input, setInput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [aiHealth, setAiHealth] = useState<{
    mode: "mock" | "live";
    chatModel: string;
    isDemo: boolean;
  }>({ mode: "mock", chatModel: "@cf/zai-org/glm-4.7-flash", isDemo: true });

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Load AI health status (authenticated)
  useEffect(() => {
    fetch("/api/assistant/health", {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as {
          mode?: "mock" | "live";
          chatModel?: string;
          isDemo?: boolean;
        } | null;
        if (data?.mode && data?.chatModel) {
          setAiHealth({
            mode: data.mode,
            chatModel: data.chatModel,
            isDemo: Boolean(data.isDemo),
          });
        }
      })
      .catch(() => null);
  }, []);

  // Reset conversation state & fetch workspace-scoped conversations whenever workspace changes!
  useEffect(() => {
    abortRef.current?.abort();
    setGenerating(false);
    setActiveConvId(null);
    setMessages([]);
    setError(null);

    let active = true;
    fetch(
      `/api/assistant/conversations?workspaceId=${encodeURIComponent(activeWorkspace.id)}`,
      {
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as { conversations?: ConversationRow[] } | null;
        if (active && data?.conversations) {
          setConversations(data.conversations);
        }
      })
      .catch(() => null);

    return () => {
      active = false;
    };
  }, [activeWorkspace.id]);

  // Auto-scroll transcript as tokens arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  async function refreshConversations() {
    const res = await fetch(
      `/api/assistant/conversations?workspaceId=${encodeURIComponent(activeWorkspace.id)}`,
      {
        headers: { "X-Solvia-Demo": "true" },
        credentials: "include",
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { conversations: ConversationRow[] };
      setConversations(data.conversations);
    }
  }

  async function loadConversation(convId: string) {
    abortRef.current?.abort();
    setGenerating(false);
    setError(null);
    setActiveConvId(convId);
    setMobileHistoryOpen(false);

    const res = await fetch(`/api/assistant/conversations/${convId}`, {
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    });
    if (!res.ok) {
      setError("Could not load conversation.");
      return;
    }
    const data = (await res.json()) as {
      messages: MessageRow[];
    };
    setMessages(data.messages || []);
  }

  async function createNewConversation(): Promise<string | null> {
    const res = await fetch("/api/assistant/conversations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Solvia-Demo": "true",
      },
      credentials: "include",
      body: JSON.stringify({
        workspaceId: activeWorkspace.id,
        language,
      }),
    });
    if (!res.ok) {
      setError("Could not start a new conversation.");
      return null;
    }
    const data = (await res.json()) as { conversation: ConversationRow };
    setConversations((prev) => [data.conversation, ...prev]);
    setActiveConvId(data.conversation.id);
    setMessages([]);
    setMobileHistoryOpen(false);
    return data.conversation.id;
  }

  async function handleSend(text: string, regenerate = false) {
    const trimmed = text.trim();
    if (!trimmed || generating) return;

    setError(null);
    setInput("");

    let convId = activeConvId;
    if (!convId) {
      convId = await createNewConversation();
      if (!convId) return;
    }

    const tempUserId = `tmp_u_${Date.now()}`;
    const tempAssistantId = `tmp_a_${Date.now()}`;

    if (!regenerate) {
      setMessages((prev) => [
        ...prev,
        { id: tempUserId, role: "user", content: trimmed, status: "completed" },
        { id: tempAssistantId, role: "assistant", content: "", status: "streaming" },
      ]);
    } else {
      setMessages((prev) => [
        ...prev,
        { id: tempAssistantId, role: "assistant", content: "", status: "streaming" },
      ]);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);

    try {
      const clientRequestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch(`/api/assistant/conversations/${convId}/messages/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          content: trimmed,
          language,
          clientRequestId,
          regenerate,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errBody.error || "Unable to get a response from SOLVIA AI.");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId ? { ...m, status: "failed", content: "" } : m
          )
        );
        return;
      }

      if (!res.body) {
        setError("Streaming response body was empty.");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "";
      let realMessageId = tempAssistantId;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            const payloadStr = line.slice(5).trim();
            if (!payloadStr) continue;
            try {
              const payload = JSON.parse(payloadStr) as Record<string, unknown>;
              if (currentEvent === "meta") {
                realMessageId = String(payload.messageId || tempAssistantId);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempAssistantId
                      ? {
                          ...m,
                          id: realMessageId,
                          modelId: String(payload.modelId || ""),
                          language: String(payload.language || "en"),
                          isDemoResponse: Boolean(payload.isDemo),
                        }
                      : m
                  )
                );
              } else if (currentEvent === "token") {
                const chunk = String(payload.text || "");
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === realMessageId || m.id === tempAssistantId
                      ? { ...m, content: m.content + chunk }
                      : m
                  )
                );
              } else if (currentEvent === "structured") {
                const structured = payload as unknown as StructuredAIOutput;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === realMessageId || m.id === tempAssistantId
                      ? { ...m, structuredPayload: structured }
                      : m
                  )
                );
              } else if (currentEvent === "done") {
                const status =
                  payload.status === "cancelled" ? "cancelled" : "completed";
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === realMessageId || m.id === tempAssistantId
                      ? { ...m, status }
                      : m
                  )
                );
              } else if (currentEvent === "error") {
                setError(String(payload.error || "AI generation failed."));
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === realMessageId || m.id === tempAssistantId
                      ? { ...m, status: "failed" }
                      : m
                  )
                );
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }
      }

      await refreshConversations();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.status === "streaming" ? { ...m, status: "cancelled" } : m
          )
        );
      } else {
        setError("Connection interrupted while streaming response.");
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setGenerating(false);
  }

  async function handleRename(convId: string) {
    if (!renameValue.trim()) return;
    const res = await fetch(`/api/assistant/conversations/${convId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Solvia-Demo": "true",
      },
      credentials: "include",
      body: JSON.stringify({ title: renameValue.trim() }),
    });
    if (res.ok) {
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: renameValue.trim() } : c))
      );
      setRenamingId(null);
    }
  }

  async function handleDelete(convId: string) {
    const res = await fetch(`/api/assistant/conversations/${convId}`, {
      method: "DELETE",
      headers: { "X-Solvia-Demo": "true" },
      credentials: "include",
    });
    if (res.ok) {
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
    }
  }

  async function handleFeedback(messageId: string, feedback: "up" | "down") {
    if (!activeConvId) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, feedback } : m))
    );
    await fetch(
      `/api/assistant/conversations/${activeConvId}/messages/${messageId}/feedback`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Solvia-Demo": "true",
        },
        credentials: "include",
        body: JSON.stringify({ feedback }),
      }
    ).catch(() => null);
  }

  function handleCopy(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => null);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content;
  const suggestions =
    activeWorkspace.type === "business" ? BUSINESS_SUGGESTIONS : PERSONAL_SUGGESTIONS;

  const filteredConversations = searchQuery.trim()
    ? conversations.filter((c) =>
        c.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
      )
    : conversations;

  const conversationSidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-slate-200 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            {activeWorkspace.name} Chats
          </span>
          <Button
            size="sm"
            onClick={() => {
              setActiveConvId(null);
              setMessages([]);
              setMobileHistoryOpen(false);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className="h-9 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {filteredConversations.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-400">
            No conversations in this workspace yet.
          </p>
        ) : (
          filteredConversations.map((conv) => {
            const selected = conv.id === activeConvId;
            return (
              <div
                key={conv.id}
                className={cn(
                  "group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition-colors",
                  selected
                    ? "bg-[#101014] text-[#B6F184]"
                    : "text-[#101014] hover:bg-[#F1F1EC]"
                )}
              >
                {renamingId === conv.id ? (
                  <div className="flex flex-1 items-center gap-1">
                    <Input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      className="h-7 bg-white text-xs text-slate-900"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleRename(conv.id);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleRename(conv.id)}
                      className="p-1 cursor-pointer"
                      aria-label="Save rename"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="p-1 cursor-pointer"
                      aria-label="Cancel rename"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => loadConversation(conv.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span className="truncate font-medium">{conv.title}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-80">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(conv.id);
                          setRenameValue(conv.title);
                        }}
                        className="rounded p-1 hover:bg-black/10 cursor-pointer"
                        aria-label={`Rename ${conv.title}`}
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(conv.id)}
                        className="rounded p-1 hover:bg-black/10 cursor-pointer"
                        aria-label={`Delete ${conv.title}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[540px] overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white shadow-xs">
      {/* Desktop Conversation Sidebar */}
      <div className="hidden w-64 shrink-0 border-r border-slate-200 md:block">
        {conversationSidebar}
      </div>

      {/* Mobile Conversation Drawer */}
      {mobileHistoryOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileHistoryOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] shadow-xl">
            {conversationSidebar}
          </div>
        </div>
      )}

      {/* Main Chat Pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Chat Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 md:hidden"
              aria-label="Open conversation history"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-sm font-bold text-[#0f294a]">SOLVIA AI Assistant</h1>
              <p className="text-[11px] text-slate-500">
                Scoped to <strong>{activeWorkspace.name}</strong> ({activeWorkspace.type})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={aiHealth.isDemo ? "warning" : "success"}>
              {aiHealth.isDemo ? (
                <>
                  <FlaskConical className="h-3 w-3" />
                  DEMO MODE (Mock AI)
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3" />
                  LIVE AI ({aiHealth.chatModel})
                </>
              )}
            </Badge>
            <Select
              aria-label="Assistant language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as RequestedLanguage)}
              className="h-8 w-32 text-xs"
            >
              <option value="auto">Auto-detect</option>
              <option value="en">English</option>
              <option value="fil">Filipino</option>
              <option value="taglish">Taglish</option>
            </Select>
          </div>
        </div>

        {/* Transcript / Welcome Screen */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          {messages.length === 0 ? (
            <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#101014] text-[#B6F184] shadow-sm">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-2xl font-bold tracking-tight text-[#101014]">
                Hello! I&apos;m SOLVIA.
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Tell me what you need help with. Let&apos;s figure it out together.
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Type in English, Filipino, or Taglish ·{" "}
                {activeWorkspace.type === "business" ? "Business Desk" : "Personal Desk"}
              </p>

              <div className="mt-6 grid w-full gap-2.5 sm:grid-cols-2">
                {suggestions.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-[#0f294a] cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={cn(
                      "max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[82%]",
                      msg.role === "user"
                        ? "bg-[#101014] text-[#FAFAF7]"
                        : "border border-[#E8E8E3] bg-white text-[#101014] shadow-2xs"
                    )}
                  >
                    {msg.role === "assistant" && (
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                          <Bot className="h-3.5 w-3.5 text-blue-600" />
                          SOLVIA AI
                          {msg.language ? ` · ${getLanguageLabel(msg.language as "en")}` : ""}
                        </span>
                        {msg.status === "streaming" && (
                          <span className="text-blue-600">Generating...</span>
                        )}
                        {msg.status === "cancelled" && (
                          <span className="text-amber-600">Stopped</span>
                        )}
                      </div>
                    )}

                    {msg.content ? (
                      <FormattedMessage text={msg.content} />
                    ) : msg.status === "streaming" ? (
                      <p className="text-xs text-slate-400">Thinking...</p>
                    ) : null}

                    {msg.structuredPayload && (
                      <StructuredResponseCard structured={msg.structuredPayload} />
                    )}

                    {msg.role === "assistant" && msg.status === "completed" && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-400">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedId === msg.id ? "Copied" : "Copy"}
                        </button>
                        {lastUserMessage && (
                          <button
                            type="button"
                            disabled={generating}
                            onClick={() => handleSend(lastUserMessage, true)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Regenerate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, "up")}
                          className={cn(
                            "rounded-md p-1 hover:bg-slate-100 cursor-pointer",
                            msg.feedback === "up" && "text-emerald-600"
                          )}
                          aria-label="Helpful response"
                        >
                          <ThumbsUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, "down")}
                          className={cn(
                            "rounded-md p-1 hover:bg-slate-100 cursor-pointer",
                            msg.feedback === "down" && "text-rose-600"
                          )}
                          aria-label="Unhelpful response"
                        >
                          <ThumbsDown className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div className="mx-4 mb-2 rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(input);
          }}
          className="border-t border-slate-200 bg-slate-50/70 p-3 sm:p-4"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message SOLVIA in English, Filipino, or Taglish..."
              disabled={generating}
              aria-label="Message SOLVIA"
              className="bg-white"
            />
            {generating ? (
              <Button type="button" variant="danger" onClick={handleStop}>
                <Square className="h-3.5 w-3.5" />
                Stop
              </Button>
            ) : (
              <Button type="submit" disabled={!input.trim()}>
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </Button>
            )}
          </div>
          <p className="mx-auto mt-1.5 max-w-3xl text-center text-[11px] text-slate-400">
            Language: {getLanguageLabel(language)} · Model: {aiHealth.chatModel} ·{" "}
            {aiHealth.isDemo ? "Simulated Demo Mode" : "Live Cloudflare Workers AI"}
          </p>
        </form>
      </div>
    </div>
  );
}
