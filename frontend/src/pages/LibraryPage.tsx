import React from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, FileText, Trash2 } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { AttachmentMeta, Conversation } from "@/types";

export const LibraryPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useAppStore();

  const { data: files = [] } = useQuery<AttachmentMeta[]>({
    queryKey: ["files", activeWorkspaceId],
    queryFn: () =>
      apiFetch<AttachmentMeta[]>(
        `/files?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: archivedConvs = [] } = useQuery<Conversation[]>({
    queryKey: ["conversations", "archived", activeWorkspaceId],
    queryFn: () =>
      apiFetch<Conversation[]>(
        `/conversations?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}&archived=true`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const handleDeleteFile = async (id: string) => {
    await apiFetch(`/files/${id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["files"] });
  };

  const handleUnarchive = async (id: string) => {
    await apiFetch(`/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_archived: false }),
    });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
  };

  return (
    <AppLayout title="Library — Documents & Archives">
      <div className="mx-auto max-w-5xl space-y-8 p-6">
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Uploaded Documents & Images</h2>
          {files.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 text-xs text-text-secondary">
              No uploaded files in this workspace yet. Attach PDF, DOCX, CSV, TXT, code, or images directly in chat.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {files.map((f) => (
                <div
                  key={f.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <FileText className="h-4 w-4 text-cyan-400 shrink-0" />
                      <span className="truncate">{f.filename}</span>
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      {(f.size_bytes / 1024).toFixed(1)} KB · {f.chunk_count ?? 0} chunks · {f.processing_status}
                    </div>
                    {f.text_preview && (
                      <p className="line-clamp-2 text-[11px] text-text-secondary">{f.text_preview}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteFile(f.id)}
                    className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-rose-400"
                    title="Delete file"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Archived Conversations</h2>
          {archivedConvs.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 text-xs text-text-secondary">
              No archived conversations.
            </div>
          ) : (
            <div className="space-y-2">
              {archivedConvs.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-xl border border-border-subtle bg-bg-card px-4 py-3 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => navigate(`/c/${c.id}`)}
                    className="font-medium text-text-primary hover:underline"
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnarchive(c.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 py-1 hover:bg-bg-hover"
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
};

