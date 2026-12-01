import React, { useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Archive,
  BarChart3,
  BookOpen,
  Boxes,
  Check,
  ChevronsUpDown,
  GitBranch,
  HelpCircle,
  History,
  Layers,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings,
  Sliders,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import type { Conversation } from "@/types";

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId?: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onArchiveConversation: (id: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onCreateWorkspace: (name: string) => Promise<void>;
  onOpenHelp: () => void;
  onLogout: () => void;
}

function groupConversationsByDate(conversations: Conversation[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDay = 86400000;

  const groups: Record<string, Conversation[]> = {
    Today: [],
    Yesterday: [],
    "Previous 7 Days": [],
    "Previous 30 Days": [],
  };

  for (const c of conversations) {
    const ts = new Date(c.updated_at).getTime();
    if (ts >= startOfToday) {
      groups["Today"].push(c);
    } else if (ts >= startOfToday - oneDay) {
      groups["Yesterday"].push(c);
    } else if (ts >= startOfToday - 7 * oneDay) {
      groups["Previous 7 Days"].push(c);
    } else {
      groups["Previous 30 Days"].push(c);
    }
  }
  return groups;
}

export const Sidebar: React.FC<SidebarProps> = ({
  conversations,
  activeConversationId,
  searchQuery,
  onSearchChange,
  onNewChat,
  onRenameConversation,
  onArchiveConversation,
  onDeleteConversation,
  onCreateWorkspace,
  onOpenHelp,
  onLogout,
}) => {
  const navigate = useNavigate();
  const { user, workspaces, activeWorkspaceId, setActiveWorkspaceId, sidebarOpen, setSidebarOpen } =
    useAppStore();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  const grouped = useMemo(() => groupConversationsByDate(conversations), [conversations]);

  if (!sidebarOpen) return null;

  const primaryNav = [
    { to: "/models", label: "Explore Models", icon: Boxes },
    { to: "/library", label: "Library", icon: BookOpen },
  ];

  const routingNav = [
    { to: "/router", label: "Intelligent Router", icon: GitBranch },
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/benchmarks", label: "Benchmarks", icon: Sparkles },
    { to: "/history", label: "Request History", icon: History },
    { to: "/rules", label: "Routing Rules", icon: Sliders },
  ];

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-[#262626] bg-bg-sidebar text-text-primary select-none">
      {/* Top Bar: Clean Brand + New Chat Icon */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-[#242424] transition"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-md border border-[#3A3A3A] bg-[#262626] text-[11px] font-bold text-[#F5F5F5]">
            R
          </div>
          <span className="text-[13px] font-semibold tracking-wider text-[#F5F5F5]">ROUTEX</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-[#242424] hover:text-[#F5F5F5] transition"
            title="New Chat"
            aria-label="New Chat"
          >
            <SquarePen className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-[#242424] hover:text-[#F5F5F5] md:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* New Chat Pill + Subtle Dark Search */}
      <div className="px-3 pb-2.5 space-y-2">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full items-center gap-2.5 rounded-xl bg-[#242424] px-3 py-2 text-[13px] font-medium text-[#F5F5F5] hover:bg-[#2C2C2C] transition"
        >
          <Plus className="h-4 w-4 text-[#A1A1AA]" />
          <span>New Chat</span>
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#71717A]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search chats..."
            className="w-full rounded-xl border border-[#2A2A2A] bg-[#1F1F1F] py-1.5 pl-8 pr-3 text-xs text-[#E5E5E5] placeholder:text-[#71717A] focus:border-[#3F3F46] focus:bg-[#242424] focus:outline-none transition"
          />
        </div>
      </div>

      {/* Scrollable Body: Navigation + Conversations */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2 space-y-4">
        {/* Primary Navigation */}
        <nav className="space-y-0.5">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                    isActive
                      ? "bg-[#262626] font-medium text-[#F5F5F5]"
                      : "text-[#A1A1AA] hover:bg-[#222222] hover:text-[#F5F5F5]"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0 opacity-80" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Routing & Analytics Navigation */}
        <div className="space-y-0.5">
          <div className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
            Routing &amp; Insights
          </div>
          <nav className="space-y-0.5">
            {routingNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                      isActive
                        ? "bg-[#262626] font-medium text-[#F5F5F5]"
                        : "text-[#A1A1AA] hover:bg-[#222222] hover:text-[#F5F5F5]"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-80" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Conversation History */}
        <div className="border-t border-[#242424] pt-3 space-y-3">
          {Object.entries(grouped).map(([label, items]) =>
            items.length > 0 ? (
              <div key={label} className="space-y-0.5">
                <div className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
                  {label}
                </div>
                {items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isEditing = editingId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                        isActive
                          ? "bg-[#262626] text-[#F5F5F5] font-medium"
                          : "text-[#A1A1AA] hover:bg-[#222222] hover:text-[#F5F5F5]"
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex flex-1 items-center gap-1">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && editTitle.trim()) {
                                onRenameConversation(conv.id, editTitle.trim());
                                setEditingId(null);
                              } else if (e.key === "Escape") {
                                setEditingId(null);
                              }
                            }}
                            autoFocus
                            className="w-full rounded bg-[#1B1B1B] px-1.5 py-0.5 text-xs text-[#F5F5F5] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (editTitle.trim()) onRenameConversation(conv.id, editTitle.trim());
                              setEditingId(null);
                            }}
                            className="p-0.5 text-emerald-400"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => navigate(`/c/${conv.id}`)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                            <span className="truncate">{conv.title}</span>
                          </button>
                          <div className="hidden items-center gap-0.5 group-hover:flex">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(conv.id);
                                setEditTitle(conv.title);
                              }}
                              className="rounded p-1 hover:bg-[#333333]"
                              title="Rename"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onArchiveConversation(conv.id)}
                              className="rounded p-1 hover:bg-[#333333]"
                              title="Archive"
                            >
                              <Archive className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteConversation(conv.id)}
                              className="rounded p-1 hover:bg-[#333333] hover:text-rose-400"
                              title="Delete"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null
          )}

          {conversations.length === 0 && (
            <p className="px-2.5 py-2 text-xs text-[#71717A]">No conversations yet.</p>
          )}
        </div>
      </div>

      {/* Bottom: Clean Account & Workspace Menu */}
      <div className="relative border-t border-[#242424] p-2.5">
        {accountMenuOpen && (
          <div className="absolute bottom-[68px] left-2.5 right-2.5 z-40 rounded-2xl border border-[#353535] bg-[#242424] p-1.5 shadow-2xl space-y-1">
            {user && (
              <div className="px-2.5 py-1.5 border-b border-[#303030]">
                <div className="truncate text-xs font-medium text-[#F5F5F5]">{user.full_name}</div>
                <div className="truncate text-[11px] text-[#71717A]">{user.email}</div>
              </div>
            )}

            <div className="py-1">
              <div className="flex items-center justify-between px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
                <span className="inline-flex items-center gap-1">
                  <Layers className="h-3 w-3" /> Workspaces
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingWs(!creatingWs)}
                  className="rounded p-0.5 text-[#A1A1AA] hover:bg-[#333333] hover:text-white"
                  title="New workspace"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              <div className="max-h-32 overflow-y-auto space-y-0.5">
                {workspaces.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setActiveWorkspaceId(w.id);
                      setAccountMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      w.id === activeWorkspaceId
                        ? "bg-white/10 font-medium text-[#F5F5F5]"
                        : "text-[#A1A1AA] hover:bg-[#303030] hover:text-[#F5F5F5]"
                    }`}
                  >
                    <span className="truncate">{w.name}</span>
                    {w.id === activeWorkspaceId && (
                      <Check className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                    )}
                  </button>
                ))}
              </div>

              {creatingWs && (
                <div className="mt-1.5 flex items-center gap-1 px-1">
                  <input
                    type="text"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === "Enter" && newWsName.trim()) {
                        await onCreateWorkspace(newWsName.trim());
                        setNewWsName("");
                        setCreatingWs(false);
                      } else if (e.key === "Escape") {
                        setCreatingWs(false);
                      }
                    }}
                    placeholder="Workspace name"
                    autoFocus
                    className="min-w-0 flex-1 rounded-lg border border-[#3A3A3A] bg-[#1B1B1B] px-2 py-1 text-xs text-[#F5F5F5] focus:border-violet-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (newWsName.trim()) {
                        await onCreateWorkspace(newWsName.trim());
                        setNewWsName("");
                        setCreatingWs(false);
                      }
                    }}
                    className="rounded-lg bg-[#F5F5F5] px-2 py-1 text-[11px] font-medium text-[#171717]"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>

            <div className="border-t border-[#303030] pt-1 space-y-0.5">
              <NavLink
                to="/settings"
                onClick={() => setAccountMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:bg-[#303030] hover:text-[#F5F5F5] transition"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings</span>
              </NavLink>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenHelp();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#A1A1AA] hover:bg-[#303030] hover:text-[#F5F5F5] transition"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Help &amp; Shortcuts</span>
              </button>
            </div>

            <div className="border-t border-[#303030] pt-1">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#A1A1AA] hover:bg-rose-500/10 hover:text-rose-400 transition"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setAccountMenuOpen((o) => !o)}
          aria-label="Account and workspace menu"
          className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#222222] transition"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2C2C2C] text-xs font-semibold text-[#F5F5F5] ring-1 ring-[#3A3A3A]">
              {(user?.full_name || "R").slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-[#F5F5F5] leading-tight">
                {user?.full_name || "ROUTEX User"}
              </div>
              <div className="truncate text-[11px] text-[#71717A] leading-tight mt-0.5">
                {activeWorkspace?.name || "Personal Workspace"}
              </div>
            </div>
          </div>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-[#71717A]" />
        </button>
      </div>
    </aside>
  );
};
