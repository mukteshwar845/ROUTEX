import React, { useEffect, useRef } from "react";
import { ArrowUp, FileText, Image as ImageIcon, Loader2, Paperclip, Square, X } from "lucide-react";
import type { AttachmentMeta, ModelPreference } from "@/types";

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  isStreaming: boolean;
  attachments: AttachmentMeta[];
  onUploadFiles: (files: FileList) => Promise<void>;
  onRemoveAttachment: (id: string) => void;
  isUploading: boolean;
  modelPreference: ModelPreference;
  onChangeModelPreference: (pref: ModelPreference) => void;
}

const PREF_OPTIONS: Array<{ value: ModelPreference; label: string; hint: string }> = [
  { value: "auto", label: "Auto — Recommended", hint: "Intelligent routing across tiers" },
  { value: "local", label: "Local Model", hint: "Ollama on-device tier" },
  { value: "balanced", label: "Balanced Model", hint: "Cost-efficient cloud tier" },
  { value: "premium", label: "Premium Model", hint: "Deep reasoning & coding tier" },
];

export const ChatComposer: React.FC<ChatComposerProps> = ({
  value,
  onChange,
  onSend,
  onStop,
  isStreaming,
  attachments,
  onUploadFiles,
  onRemoveAttachment,
  isUploading,
  modelPreference,
  onChangeModelPreference,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && (value.trim() || attachments.length > 0)) {
        onSend();
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onUploadFiles(e.target.files);
      e.target.value = "";
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="rounded-3xl border border-border-subtle bg-bg-composer px-4 pt-3 pb-2.5 shadow-lg transition focus-within:border-neutral-500">
        {attachments.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary"
              >
                {att.is_image ? (
                  <ImageIcon className="h-3.5 w-3.5 text-cyan-400" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-violet-400" />
                )}
                <span className="max-w-[160px] truncate">{att.filename}</span>
                <span className="text-[11px] text-text-secondary">
                  {(att.size_bytes / 1024).toFixed(1)} KB
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="rounded p-0.5 text-text-secondary hover:bg-white/10 hover:text-white"
                  aria-label={`Remove ${att.filename}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message ROUTEX..."
          aria-label="Message ROUTEX"
          className="w-full resize-none bg-transparent text-[15px] leading-6 text-text-primary placeholder:text-text-secondary focus:outline-none max-h-[220px]"
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.json,.py,.js,.ts,.tsx,.jsx,.sql,.pdf,.docx,.png,.jpg,.jpeg,.webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isStreaming}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-white/10 hover:text-text-primary disabled:opacity-40 transition"
              title="Attach files, documents, or images"
              aria-label="Attach files"
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </button>

            <select
              value={modelPreference}
              onChange={(e) => onChangeModelPreference(e.target.value as ModelPreference)}
              aria-label="Model preference"
              className="rounded-full border border-border-subtle bg-bg-card px-3 py-1 text-xs font-medium text-text-primary focus:border-violet-500 focus:outline-none"
            >
              {PREF_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-neutral-200 transition"
                title="Stop generation"
                aria-label="Stop generation"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!value.trim() && attachments.length === 0}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-neutral-600 disabled:text-neutral-400 transition"
                title="Send message"
                aria-label="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-text-secondary">
        ROUTEX automatically routes requests to the most cost-effective model. Verify critical code and data outputs.
      </p>
    </div>
  );
};

