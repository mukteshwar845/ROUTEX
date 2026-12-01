import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Pencil,
  RefreshCw,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import type { Message, ModelInfo } from "@/types";

interface MessageBubbleProps {
  message: Message;
  showRoutingMetadata: boolean;
  availableModels: ModelInfo[];
  onEditUserMessage?: (messageId: string, newContent: string) => void;
  onRegenerate?: (messageId: string) => void;
  onRetryWithModel?: (messageId: string, modelId: string) => void;
  onFeedback?: (messageId: string, rating: "up" | "down") => void;
  onShare?: () => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  showRoutingMetadata,
  availableModels,
  onEditUserMessage,
  onRegenerate,
  onRetryWithModel,
  onFeedback,
  onShare,
}) => {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(message.content);
  const [traceOpen, setTraceOpen] = useState(false);
  const [retryOpen, setRetryOpen] = useState(false);
  const [liked, setLiked] = useState<"up" | "down" | null>(null);

  const isUser = message.role === "user";
  const meta = message.execution_metadata_json;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleSaveEdit = () => {
    if (editText.trim() && onEditUserMessage) {
      onEditUserMessage(message.id, editText.trim());
    }
    setEditing(false);
  };

  const handleVote = (rating: "up" | "down") => {
    setLiked(rating);
    onFeedback?.(message.id, rating);
  };

  if (isUser) {
    return (
      <div className="group flex justify-end py-3">
        <div className="max-w-[82%] space-y-2">
          {message.attachments_json?.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {message.attachments_json.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs text-text-secondary"
                >
                  <FileText className="h-3.5 w-3.5 text-cyan-400" />
                  {att.filename}
                </span>
              ))}
            </div>
          )}

          {editing ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-composer p-3">
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                className="w-full min-w-[280px] resize-y bg-transparent text-[15px] text-text-primary focus:outline-none"
              />
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-lg px-3 py-1 text-xs text-text-secondary hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="rounded-lg bg-white px-3 py-1 text-xs font-medium text-black hover:bg-neutral-200"
                >
                  Save & Submit
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              {onEditUserMessage && (
                <button
                  type="button"
                  onClick={() => {
                    setEditText(message.content);
                    setEditing(true);
                  }}
                  className="mt-2 opacity-0 group-hover:opacity-100 rounded-md p-1.5 text-text-secondary hover:bg-white/10 hover:text-white transition"
                  title="Edit message"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <div className="rounded-3xl bg-bg-composer px-4 py-2.5 text-[15px] leading-6 text-text-primary whitespace-pre-wrap">
                {message.content}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="group py-4">
      <div className="flex items-start gap-3.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card text-xs font-semibold text-violet-300">
          <Sparkles className="h-3.5 w-3.5" />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          {showRoutingMetadata && meta && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
              <button
                type="button"
                onClick={() => setTraceOpen(!traceOpen)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-card px-2.5 py-0.5 hover:border-violet-500/50 hover:text-text-primary transition"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                <span className="font-medium text-text-primary">{meta.model_name || "ROUTEX"}</span>
                {meta.tier && (
                  <span className="rounded bg-white/10 px-1.5 py-0.2 uppercase text-[10px] text-violet-300">
                    {meta.tier}
                  </span>
                )}
                {typeof meta.complexity_score === "number" && (
                  <span>
                    {meta.complexity_level ? `${meta.complexity_level.toUpperCase()} ` : ""}
                    {meta.complexity_score}/100
                  </span>
                )}
                {typeof meta.cost_usd === "number" && (
                  <span>${meta.cost_usd.toFixed(6)}</span>
                )}
                {meta.override_used && (
                  <span className="rounded bg-cyan-500/15 px-1.5 py-0.2 text-[10px] text-cyan-300">
                    Override
                  </span>
                )}
                {meta.escalated && (
                  <span className="text-amber-400">Escalated ×{meta.escalation_count}</span>
                )}
                {traceOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
          )}

          {traceOpen && meta && (
            <div className="rounded-xl border border-border-subtle bg-bg-card p-3.5 text-xs text-text-secondary space-y-2.5">
              {meta.original_prompt && (
                <div className="border-b border-border-subtle/60 pb-2">
                  <span className="block text-[10px] uppercase text-text-secondary">Original Request</span>
                  <p className="mt-0.5 text-text-primary line-clamp-2">{meta.original_prompt}</p>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <span className="block text-[10px] uppercase">Task &amp; Complexity</span>
                  <span className="text-text-primary font-medium">
                    {meta.task_category} · {meta.complexity_level || meta.reasoning_depth} ({meta.complexity_score ?? 0}/100)
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase">Tokens (In / Out)</span>
                  <span className="text-text-primary font-medium">
                    {meta.input_tokens ?? 0} / {meta.output_tokens ?? 0}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase">Est. vs Actual Cost</span>
                  <span className="text-text-primary font-medium">
                    ${(meta.estimated_cost_usd ?? 0).toFixed(6)} / ${(meta.cost_usd ?? 0).toFixed(6)}
                    {meta.cost_basis ? ` (${meta.cost_basis})` : ""}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase">Time &amp; Validation</span>
                  <span className="text-text-primary font-medium">
                    {meta.latency_ms ? `${Math.round(meta.latency_ms)} ms` : "—"} ·{" "}
                    <span
                      className={
                        meta.validation_status === "passed"
                          ? "text-emerald-400"
                          : meta.validation_status === "failed"
                            ? "text-rose-400"
                            : "text-text-secondary"
                      }
                    >
                      {meta.validation_status || "not_run"}
                      {typeof meta.quality_score === "number" ? ` (${meta.quality_score})` : ""}
                    </span>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/60 pt-2">
                <div>
                  <span className="text-text-primary font-medium">Selection Reason: </span>
                  {meta.routing_reason}
                </div>
                {typeof meta.baseline_estimated_cost_usd === "number" && (
                  <span className="text-emerald-400 font-medium">
                    Baseline ({meta.baseline_model || "Premium"}): ${meta.baseline_estimated_cost_usd.toFixed(6)}
                  </span>
                )}
              </div>

              {meta.validation_checks && meta.validation_checks.length > 0 && (
                <div className="border-t border-border-subtle/60 pt-2">
                  <span className="block text-[10px] uppercase mb-1">Validation Checks ({meta.evaluation_method})</span>
                  <div className="flex flex-wrap gap-1.5">
                    {meta.validation_checks.map((chk) => (
                      <span
                        key={chk.name}
                        title={chk.detail}
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          chk.passed ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {chk.passed ? "✓" : "✕"} {chk.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {meta.escalation_history && meta.escalation_history.length > 1 && (
                <div className="border-t border-border-subtle/60 pt-2">
                  <span className="block text-[10px] uppercase mb-1">Escalation History</span>
                  <div className="space-y-1">
                    {meta.escalation_history.map((h) => (
                      <div key={h.attempt} className="flex flex-wrap items-center justify-between gap-2 rounded bg-bg-primary/60 px-2 py-1 text-[11px]">
                        <span>
                          #{h.attempt} {h.model_name} ({h.tier}) — <strong className="capitalize">{h.status}</strong>
                        </span>
                        <span>
                          {h.tokens} tok · ${h.cost_usd.toFixed(6)} · {Math.round(h.latency_ms)} ms
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {meta.subtasks && meta.subtasks.length > 0 && (
                <div className="border-t border-border-subtle/60 pt-2">
                  <span className="block text-[10px] uppercase mb-1">Decomposed Subtasks</span>
                  <div className="space-y-1">
                    {meta.subtasks.map((st) => (
                      <div key={st.index} className="flex flex-wrap items-center justify-between gap-2 rounded bg-bg-primary/60 px-2 py-1 text-[11px]">
                        <span className="truncate max-w-[320px]">{st.title}</span>
                        <span>
                          {st.model_name || "N/A"} ({st.tier}) · {st.status} · {st.tokens ?? 0} tok
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {meta.alternative_models && meta.alternative_models.length > 0 && (
                <div className="border-t border-border-subtle/60 pt-2">
                  <span className="block text-[10px] uppercase mb-1">Alternative Models Considered</span>
                  <div className="flex flex-wrap gap-1.5">
                    {meta.alternative_models.map((alt) => (
                      <button
                        key={alt.model_id}
                        type="button"
                        onClick={() => onRetryWithModel?.(message.id, alt.model_id)}
                        disabled={!onRetryWithModel}
                        className="rounded-lg border border-border-subtle bg-bg-primary px-2 py-0.5 text-[11px] hover:border-cyan-400/50 hover:text-text-primary disabled:opacity-70"
                        title="Override and retry with this model"
                      >
                        {alt.display_name} ({alt.tier} · ~${alt.estimated_cost_usd.toFixed(6)})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {message.is_partial && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                Response interrupted ({message.error_message || "stopped before completion"}). Partial output preserved.
              </span>
            </div>
          )}

          <MarkdownRenderer content={message.content} />

          <div className="relative flex flex-wrap items-center gap-1 pt-1 text-text-secondary">
            <button
              type="button"
              onClick={handleCopy}
              className="rounded-md p-1.5 hover:bg-white/10 hover:text-text-primary transition"
              title="Copy response"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => handleVote("up")}
              className={`rounded-md p-1.5 hover:bg-white/10 transition ${
                liked === "up" ? "text-emerald-400" : "hover:text-text-primary"
              }`}
              title="Like response"
            >
              <ThumbsUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleVote("down")}
              className={`rounded-md p-1.5 hover:bg-white/10 transition ${
                liked === "down" ? "text-rose-400" : "hover:text-text-primary"
              }`}
              title="Dislike response"
            >
              <ThumbsDown className="h-3.5 w-3.5" />
            </button>
            {onRegenerate && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                className="rounded-md p-1.5 hover:bg-white/10 hover:text-text-primary transition"
                title="Regenerate response"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
            {onShare && (
              <button
                type="button"
                onClick={onShare}
                className="rounded-md p-1.5 hover:bg-white/10 hover:text-text-primary transition"
                title="Share conversation"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            )}
            {onRetryWithModel && availableModels.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setRetryOpen(!retryOpen)}
                  className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-white/10 hover:text-text-primary transition"
                >
                  Retry with model
                  <ChevronDown className="h-3 w-3" />
                </button>
                {retryOpen && (
                  <div className="absolute left-0 bottom-8 z-30 w-60 rounded-xl border border-border-subtle bg-bg-card p-1 shadow-xl">
                    {availableModels.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setRetryOpen(false);
                          onRetryWithModel(message.id, m.id);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-bg-hover"
                      >
                        <span className="truncate">{m.display_name}</span>
                        <span className="text-[10px] uppercase text-text-secondary">{m.tier}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

