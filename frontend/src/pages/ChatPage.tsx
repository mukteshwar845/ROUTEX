import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  Bug,
  Code2,
  FileSearch,
  Loader2,
  Sparkles,
} from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { ChatComposer } from "@/components/ChatComposer";
import { MessageBubble } from "@/components/MessageBubble";
import { apiFetch, streamChatRequest } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { AttachmentMeta, Conversation, Message, ModelInfo } from "@/types";

const SUGGESTION_CARDS = [
  {
    title: "Write Code",
    desc: "Build a clean FastAPI endpoint or TypeScript hook",
    icon: Code2,
    prompt: "Write a production-ready Python async function with exponential backoff retry and type hints.",
  },
  {
    title: "Debug & Fix",
    desc: "Diagnose tracebacks, race conditions, or SQL bottlenecks",
    icon: Bug,
    prompt: "Help me debug an intermittent async SQLAlchemy connection pool timeout in FastAPI.",
  },
  {
    title: "Learn Something",
    desc: "Break down complex concepts clearly step by step",
    icon: BookOpen,
    prompt: "Explain how circuit breakers and token bucket rate limiters work together in distributed APIs.",
  },
  {
    title: "Analyse Documents",
    desc: "Summarise reports, extract dates, and recommend actions",
    icon: FileSearch,
    prompt: "Summarise this report, extract important dates, and recommend a strategy based on the attached document.",
  },
];

export const ChatPage: React.FC = () => {
  const { id: conversationId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeWorkspaceId, modelPreference, setModelPreference, preferences } = useAppStore();

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamId, setStreamId] = useState<string | null>(null);
  const [streamingAssistant, setStreamingAssistant] = useState<Message | null>(null);
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<Message | null>(null);
  const [routingNotice, setRoutingNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastFailedPayload, setLastFailedPayload] = useState<Record<string, any> | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const preserveErrorRef = useRef(false);

  const { data: conversation, isLoading } = useQuery<Conversation>({
    queryKey: ["conversation", conversationId],
    queryFn: () => apiFetch<Conversation>(`/conversations/${conversationId}`),
    enabled: Boolean(conversationId),
  });

  const { data: availableModels = [] } = useQuery<ModelInfo[]>({
    queryKey: ["models", "available"],
    queryFn: () => apiFetch<ModelInfo[]>("/models?available_only=true"),
  });

  const messages: Message[] = [
    ...(conversation?.messages || []),
    ...(optimisticUserMsg ? [optimisticUserMsg] : []),
    ...(streamingAssistant ? [streamingAssistant] : []),
  ];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streamingAssistant?.content]);

  useEffect(() => {
    // Clear transient stream UI when switching conversations
    setOptimisticUserMsg(null);
    setStreamingAssistant(null);
    setRoutingNotice(null);
    if (preserveErrorRef.current) {
      preserveErrorRef.current = false;
      return;
    }
    setErrorBanner(null);
    setLastFailedPayload(null);
  }, [conversationId]);

  const handleUploadFiles = async (fileList: FileList) => {
    setIsUploading(true);
    setErrorBanner(null);
    try {
      for (const file of Array.from(fileList)) {
        const form = new FormData();
        form.append("file", file);
        if (activeWorkspaceId) form.append("workspace_id", activeWorkspaceId);
        if (conversationId) form.append("conversation_id", conversationId);

        const uploaded = await apiFetch<AttachmentMeta>("/files/upload", {
          method: "POST",
          body: form,
        });
        setAttachments((prev) => [...prev, uploaded]);
      }
    } catch (err: any) {
      setErrorBanner(err.message || "File upload failed.");
    } finally {
      setIsUploading(false);
    }
  };

  const runStream = async (payload: Record<string, any>, showOptimisticUser: boolean) => {
    setIsStreaming(true);
    setErrorBanner(null);
    setRoutingNotice("Analyzing request complexity & selecting optimal model...");
    const controller = new AbortController();
    abortRef.current = controller;

    if (showOptimisticUser) {
      setOptimisticUserMsg({
        id: `temp-user-${Date.now()}`,
        conversation_id: conversationId || "pending",
        parent_id: null,
        role: "user",
        content: payload.message,
        attachments_json: attachments,
        execution_metadata_json: null,
        is_partial: false,
        error_message: null,
        created_at: new Date().toISOString(),
      });
    }

    setStreamingAssistant({
      id: `temp-assistant-${Date.now()}`,
      conversation_id: conversationId || "pending",
      parent_id: null,
      role: "assistant",
      content: "",
      attachments_json: [],
      execution_metadata_json: null,
      is_partial: false,
      error_message: null,
      created_at: new Date().toISOString(),
    });

    let createdConvId: string | null = conversationId || null;
    let hadError = false;

    try {
      await streamChatRequest(
        payload,
        {
          onSession: (s) => {
            setStreamId(s.stream_id);
            createdConvId = s.conversation_id;
          },
          onRouting: (r) => {
            setRoutingNotice(
              `Routed to ${r.selected_model} (${r.tier}) · Complexity ${r.complexity_score}/100`
            );
          },
          onDelta: (delta) => {
            setStreamingAssistant((prev) =>
              prev ? { ...prev, content: prev.content + delta } : prev
            );
          },
          onReplaceContent: (content) => {
            setStreamingAssistant((prev) => (prev ? { ...prev, content } : prev));
          },
          onEscalation: (esc) => {
            setRoutingNotice(
              `Escalating ${esc.from_model} → ${esc.to_model}: ${esc.reason}`
            );
          },
          onMetadata: (meta) => {
            setStreamingAssistant((prev) =>
              prev ? { ...prev, execution_metadata_json: meta } : prev
            );
          },
          onError: (errMsg) => {
            hadError = true;
            setErrorBanner(errMsg);
            setLastFailedPayload({
              ...payload,
              conversation_id: createdConvId || payload.conversation_id || null,
            });
          },
          onSaved: async (saved) => {
            const targetId = saved.conversation_id || createdConvId;
            setLastFailedPayload(null);
            await queryClient.invalidateQueries({ queryKey: ["conversations"] });
            if (targetId) {
              await queryClient.invalidateQueries({ queryKey: ["conversation", targetId] });
              if (!conversationId) {
                navigate(`/c/${targetId}`, { replace: true });
              }
            }
          },
        },
        controller.signal
      );
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        hadError = true;
        setErrorBanner(err?.message || "Failed to stream response.");
        setLastFailedPayload({
          ...payload,
          conversation_id: createdConvId || payload.conversation_id || null,
        });
      }
    } finally {
      setIsStreaming(false);
      setStreamId(null);
      setOptimisticUserMsg(null);
      setStreamingAssistant(null);
      setRoutingNotice(null);
      abortRef.current = null;
      if (createdConvId) {
        queryClient.invalidateQueries({ queryKey: ["conversation", createdConvId] });
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
        if (hadError && !conversationId) {
          preserveErrorRef.current = true;
          navigate(`/c/${createdConvId}`, { replace: true });
        }
      }
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed && attachments.length === 0) return;

    const attachmentIds = attachments.map((a) => a.id);
    setInput("");
    setAttachments([]);

    await runStream(
      {
        conversation_id: conversationId || null,
        workspace_id: activeWorkspaceId,
        message: trimmed || "Please analyze the attached file(s).",
        model_preference: modelPreference,
        attachment_ids: attachmentIds,
      },
      true
    );
  };

  const handleStop = async () => {
    if (streamId) {
      try {
        await apiFetch(`/chat/stop/${streamId}`, { method: "POST" });
      } catch {
        // ignore
      }
    }
    abortRef.current?.abort();
  };

  const handleEditUserMessage = async (messageId: string, newContent: string) => {
    if (!conversationId) return;
    await runStream(
      {
        conversation_id: conversationId,
        workspace_id: activeWorkspaceId,
        message: newContent,
        model_preference: modelPreference,
        edit_message_id: messageId,
      },
      true
    );
  };

  const handleRegenerate = async (assistantMsgId: string) => {
    if (!conversationId || !conversation?.messages) return;
    const idx = conversation.messages.findIndex((m) => m.id === assistantMsgId);
    const prevUser = [...conversation.messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === "user");
    if (!prevUser) return;

    await runStream(
      {
        conversation_id: conversationId,
        workspace_id: activeWorkspaceId,
        message: prevUser.content,
        model_preference: modelPreference,
        regenerate_message_id: assistantMsgId,
      },
      false
    );
  };

  const handleRetryWithModel = async (assistantMsgId: string, explicitModelId: string) => {
    if (!conversationId || !conversation?.messages) return;
    const idx = conversation.messages.findIndex((m) => m.id === assistantMsgId);
    const prevUser = [...conversation.messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === "user");
    if (!prevUser) return;

    await runStream(
      {
        conversation_id: conversationId,
        workspace_id: activeWorkspaceId,
        message: prevUser.content,
        model_preference: "auto",
        explicit_model_id: explicitModelId,
        regenerate_message_id: assistantMsgId,
      },
      false
    );
  };

  const handleFeedback = async (messageId: string, rating: "up" | "down") => {
    await apiFetch(`/messages/${messageId}/feedback`, {
      method: "POST",
      body: JSON.stringify({ rating }),
    });
  };

  const handleShare = async () => {
    if (!conversationId) return;
    const data = await apiFetch<{ share_path: string }>(`/conversations/${conversationId}/share`, {
      method: "POST",
    });
    await navigator.clipboard.writeText(`${window.location.origin}${data.share_path}`);
  };

  const showEmptyState = !conversationId && messages.length === 0;

  return (
    <AppLayout title={conversation?.title}>
      <div className="flex h-full flex-col">
        <div className="flex-1 overflow-y-auto px-4">
          {showEmptyState ? (
            <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center py-10 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-border-subtle bg-bg-card text-violet-400 shadow">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-text-primary">
                Where should we start?
              </h2>
              <p className="mt-2 max-w-xl text-sm text-text-secondary">
                Ask anything. Write code. Explore ideas. Let ROUTEX find the right AI model for you.
              </p>

              <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
                {SUGGESTION_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => setInput(card.prompt)}
                      className="group flex items-start gap-3 rounded-2xl border border-border-subtle bg-bg-card p-4 text-left hover:border-violet-500/50 hover:bg-bg-hover transition"
                    >
                      <div className="mt-0.5 rounded-xl bg-white/5 p-2 text-cyan-400 group-hover:text-violet-300 transition">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-sm font-medium text-text-primary">{card.title}</div>
                        <div className="mt-0.5 text-xs text-text-secondary">{card.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl py-4">
              {isLoading && (
                <div className="space-y-4 py-8">
                  <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-bg-card ml-auto" />
                  <div className="h-24 w-full animate-pulse rounded-2xl bg-bg-card" />
                </div>
              )}

              {messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  showRoutingMetadata={preferences.show_routing_metadata}
                  availableModels={availableModels}
                  onEditUserMessage={msg.id.startsWith("temp-") ? undefined : handleEditUserMessage}
                  onRegenerate={msg.id.startsWith("temp-") ? undefined : handleRegenerate}
                  onRetryWithModel={msg.id.startsWith("temp-") ? undefined : handleRetryWithModel}
                  onFeedback={msg.id.startsWith("temp-") ? undefined : handleFeedback}
                  onShare={conversationId ? handleShare : undefined}
                />
              ))}

              {isStreaming && routingNotice && (
                <div className="my-2 flex items-center gap-2 text-xs text-cyan-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{routingNotice}</span>
                </div>
              )}

              {errorBanner && (
                <div className="my-3 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  <div className="space-y-1.5">
                    <p>{errorBanner}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => navigate("/models")}
                        className="text-cyan-300 underline hover:text-cyan-200"
                      >
                        Configure providers in Explore Models →
                      </button>
                      {lastFailedPayload && !isStreaming && (
                        <button
                          type="button"
                          onClick={() => runStream(lastFailedPayload, false)}
                          className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                        >
                          Retry message
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        <div className="shrink-0 bg-bg-primary px-4 pt-2 pb-4">
          <ChatComposer
            value={input}
            onChange={setInput}
            onSend={handleSend}
            onStop={handleStop}
            isStreaming={isStreaming}
            attachments={attachments}
            onUploadFiles={handleUploadFiles}
            onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
            isUploading={isUploading}
            modelPreference={modelPreference}
            onChangeModelPreference={setModelPreference}
          />
        </div>
      </div>
    </AppLayout>
  );
};

