import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Check,
  MoreHorizontal,
  PanelLeft,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { Sidebar } from "@/components/Sidebar";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { Conversation, ModelPreference, Workspace } from "@/types";

interface AppLayoutProps {
  title?: string;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ title, children }) => {
  const navigate = useNavigate();
  const { id: conversationId } = useParams();
  const queryClient = useQueryClient();
  const {
    activeWorkspaceId,
    setWorkspaces,
    setActiveWorkspaceId,
    sidebarOpen,
    toggleSidebar,
    modelPreference,
    setModelPreference,
    logout,
  } = useAppStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const { data: conversations = [] } = useQuery<Conversation[]>({
    queryKey: ["conversations", activeWorkspaceId, searchQuery],
    queryFn: () =>
      apiFetch<Conversation[]>(
        `/conversations?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}&q=${encodeURIComponent(searchQuery)}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const activeConv = conversations.find((c) => c.id === conversationId);
  const headerTitle = title || activeConv?.title || "ROUTEX";

  const handleRename = async (id: string, newTitle: string) => {
    await apiFetch(`/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: newTitle }),
    });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    queryClient.invalidateQueries({ queryKey: ["conversation", id] });
  };

  const handleArchive = async (id: string) => {
    await apiFetch(`/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_archived: true }),
    });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    if (conversationId === id) navigate("/");
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/conversations/${id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    if (conversationId === id) navigate("/");
  };

  const handleCreateWorkspace = async (name: string) => {
    const ws = await apiFetch<Workspace>("/workspaces", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    const list = await apiFetch<Workspace[]>("/workspaces");
    setWorkspaces(list);
    setActiveWorkspaceId(ws.id);
  };

  const handleShare = async () => {
    if (!conversationId) return;
    const data = await apiFetch<{ share_token: string; share_path: string }>(
      `/conversations/${conversationId}/share`,
      { method: "POST" }
    );
    const fullUrl = `${window.location.origin}${data.share_path}`;
    await navigator.clipboard.writeText(fullUrl);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    logout();
    navigate("/login");
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-primary text-text-primary">
      <Sidebar
        conversations={conversations}
        activeConversationId={conversationId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNewChat={() => navigate("/")}
        onRenameConversation={handleRename}
        onArchiveConversation={handleArchive}
        onDeleteConversation={handleDelete}
        onCreateWorkspace={handleCreateWorkspace}
        onOpenHelp={() => setHelpOpen(true)}
        onLogout={handleLogout}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Main Header */}
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-border-subtle/70 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={toggleSidebar}
              className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary transition"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              aria-label="Toggle sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <h1 className="truncate text-sm font-medium text-text-primary">{headerTitle}</h1>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={modelPreference}
              onChange={(e) => setModelPreference(e.target.value as ModelPreference)}
              aria-label="Header model selection preference"
              className="hidden sm:block rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs text-text-primary focus:outline-none"
            >
              <option value="auto">Auto — Recommended</option>
              <option value="local">Local Model</option>
              <option value="balanced">Balanced Model</option>
              <option value="premium">Premium Model</option>
            </select>

            {conversationId && (
              <>
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs text-text-primary hover:bg-bg-hover transition"
                >
                  {shareCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Share</span>
                    </>
                  )}
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMoreOpen(!moreOpen)}
                    className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                    aria-label="More conversation actions"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {moreOpen && (
                    <div className="absolute right-0 top-9 z-40 w-44 rounded-xl border border-border-subtle bg-bg-card p-1 shadow-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          handleArchive(conversationId);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-bg-hover"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>Archive chat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          handleDelete(conversationId);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-400 hover:bg-bg-hover"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete chat</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>

      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">ROUTEX Keyboard & Routing Guide</h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-lg p-1 text-text-secondary hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-text-secondary leading-5">
              <p>
                <strong className="text-text-primary">Auto Routing:</strong> Every prompt is analyzed
                for task category, reasoning depth, context size, and required capabilities (0–100 complexity
                score), then routed to the least expensive model that satisfies your workspace quality policy.
              </p>
              <p>
                <strong className="text-text-primary">Multi-Part Splitting & Escalation:</strong>{" "}
                Complex multi-clause requests are decomposed into subtasks across tiers. Responses failing
                validation automatically escalate up to your configured retry limit.
              </p>
              <p>
                <strong className="text-text-primary">Shortcuts:</strong> Press <kbd className="rounded bg-bg-composer px-1.5 py-0.5">Enter</kbd> to send, <kbd className="rounded bg-bg-composer px-1.5 py-0.5">Shift+Enter</kbd> for a new line.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

