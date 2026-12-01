import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Check,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Search,
  Share2,
  SlidersHorizontal,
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

const PREF_LABELS: Array<{ value: ModelPreference; label: string; desc: string }> = [
  { value: "auto", label: "Auto — Recommended", desc: "Intelligent cost-optimal routing" },
  { value: "local", label: "Local Model", desc: "Private Ollama on-device tier" },
  { value: "balanced", label: "Balanced Model", desc: "Efficient cloud tier" },
  { value: "premium", label: "Premium Model", desc: "Complex reasoning & code tier" },
];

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
    preferences,
    setPreferences,
    logout,
  } = useAppStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchTerm, setQuickSearchTerm] = useState("");
  const [controlsOpen, setControlsOpen] = useState(false);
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
  const headerTitle = title || activeConv?.title || "Chat Workspace";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      } else if (e.key === "Escape") {
        setQuickSearchOpen(false);
        setControlsOpen(false);
        setMoreOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const handleToggleMetadata = async () => {
    const next = !preferences.show_routing_metadata;
    setPreferences({ ...preferences, show_routing_metadata: next });
    try {
      await apiFetch("/settings", {
        method: "PATCH",
        body: JSON.stringify({ show_routing_metadata: next }),
      });
    } catch {
      // ignore if offline
    }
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

  const quickFilteredConvs = conversations.filter((c) =>
    !quickSearchTerm.trim()
      ? true
      : c.title.toLowerCase().includes(quickSearchTerm.trim().toLowerCase())
  );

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
        <header className="flex shrink-0 items-center justify-between px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={toggleSidebar}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-[#2b2b2b] hover:text-text-primary transition"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              aria-label="Toggle sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <h1 className="truncate text-xl font-bold tracking-tight text-text-primary">
              {headerTitle}
            </h1>
          </div>

          <div className="relative flex items-center gap-2.5">
            {conversationId && (
              <>
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2b2b2b] px-3.5 text-xs font-medium text-text-primary hover:bg-[#353535] transition"
                >
                  {shareCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copied</span>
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
                    onClick={() => {
                      setMoreOpen(!moreOpen);
                      setControlsOpen(false);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2b2b2b] text-text-secondary hover:bg-[#353535] hover:text-text-primary transition"
                    aria-label="More conversation actions"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {moreOpen && (
                    <div className="absolute right-0 top-11 z-40 w-44 rounded-xl border border-border-subtle bg-bg-card p-1 shadow-xl">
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

            {/* Quick Search Button */}
            <button
              type="button"
              onClick={() => {
                setQuickSearchOpen(true);
                setControlsOpen(false);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2b2b2b] text-text-primary hover:bg-[#353535] transition"
              title="Search conversations (Ctrl+K)"
              aria-label="Search conversations"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Routing & Workspace Controls Button */}
            <button
              type="button"
              onClick={() => {
                setControlsOpen(!controlsOpen);
                setMoreOpen(false);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2b2b2b] text-text-primary hover:bg-[#353535] transition"
              title="Routing & model controls"
              aria-label="Routing and model controls"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            {controlsOpen && (
              <div className="absolute right-0 top-11 z-40 w-72 rounded-2xl border border-border-subtle bg-bg-card p-3 shadow-2xl space-y-3">
                <div>
                  <div className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                    Model Routing Mode
                  </div>
                  <div className="space-y-1">
                    {PREF_LABELS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setModelPreference(opt.value);
                          setControlsOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                          modelPreference === opt.value
                            ? "bg-white/10 text-text-primary font-medium"
                            : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                        }`}
                      >
                        <div>
                          <div>{opt.label}</div>
                          <div className="text-[10px] text-text-secondary">{opt.desc}</div>
                        </div>
                        {modelPreference === opt.value && (
                          <Check className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-border-subtle pt-2 space-y-1">
                  <label className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs text-text-primary hover:bg-bg-hover cursor-pointer">
                    <span>Show routing trace</span>
                    <input
                      type="checkbox"
                      checked={preferences.show_routing_metadata}
                      onChange={handleToggleMetadata}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setControlsOpen(false);
                      navigate("/models");
                    }}
                    className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                  >
                    Models &amp; Providers →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setControlsOpen(false);
                      navigate("/rules");
                    }}
                    className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                  >
                    Routing Rules →
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>

      {/* Quick Search Modal */}
      {quickSearchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-3">
              <Search className="h-4 w-4 text-text-secondary" />
              <input
                type="text"
                autoFocus
                value={quickSearchTerm}
                onChange={(e) => setQuickSearchTerm(e.target.value)}
                placeholder="Search conversations..."
                className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-secondary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="rounded-lg p-1 text-text-secondary hover:text-text-primary"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2 space-y-1">
              {quickFilteredConvs.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-secondary">
                  No matching conversations found.
                </p>
              ) : (
                quickFilteredConvs.slice(0, 12).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setQuickSearchOpen(false);
                      setQuickSearchTerm("");
                      navigate(`/c/${c.id}`);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-text-primary hover:bg-bg-hover"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-text-secondary shrink-0" />
                    <span className="truncate">{c.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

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
                <strong className="text-text-primary">Shortcuts:</strong> Press <kbd className="rounded bg-bg-composer px-1.5 py-0.5">Enter</kbd> to send, <kbd className="rounded bg-bg-composer px-1.5 py-0.5">Shift+Enter</kbd> for a new line, <kbd className="rounded bg-bg-composer px-1.5 py-0.5">Ctrl+K</kbd> to search.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
