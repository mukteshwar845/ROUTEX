import React, { useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Archive,
  BarChart3,
  BookOpen,
  Boxes,
  Check,
  GitBranch,
  HelpCircle,
  History,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings,
  Sliders,
  Sparkles,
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
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");

  const grouped = useMemo(() => groupConversationsByDate(conversations), [conversations]);

  if (!sidebarOpen) return null;

  const navItems = [
    { to: "/models", label: "Explore Models", icon: Boxes },
    { to: "/library", label: "Library", icon: BookOpen },
    { to: "/router", label: "Intelligent Router", icon: GitBranch },
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/benchmarks", label: "Benchmarks", icon: Sparkles },
    { to: "/history", label: "Request History", icon: History },
    { to: "/rules", label: "Routing Rules", icon: Sliders },
  ];

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-border-subtle bg-bg-sidebar text-text-primary select-none">
      {/* Top logo & New Chat */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-bg-hover transition"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-500 text-xs font-bold text-white shadow">
            R
          </div>
          <span className="text-sm font-semibold tracking-wide">ROUTEX</span>
        </button>

        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary md:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3 pb-2 space-y-2">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full items-center gap-2.5 rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-sm font-medium text-text-primary hover:bg-bg-hover transition"
        >
          <Plus className="h-4 w-4 text-cyan-400" />
          <span>New Chat</span>
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-text-secondary" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search conversations..."
            className="w-full rounded-xl border border-border-subtle bg-bg-primary/60 py-1.5 pl-8 pr-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Navigation */}
      <nav className="px-2.5 py-1 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                  isActive
                    ? "bg-bg-hover font-medium text-text-primary"
                    : "text-text-secondary hover:bg-bg-hover/60 hover:text-text-primary"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Conversation History */}
      <div className="mt-2 flex-1 overflow-y-auto px-2.5 py-1 space-y-4 border-t border-border-subtle/50">
        {Object.entries(grouped).map(([label, items]) =>
          items.length > 0 ? (
            <div key={label} className="pt-2">
              <div className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
                {label}
              </div>
              <div className="space-y-0.5">
                {items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isEditing = editingId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] transition ${
                        isActive
                          ? "bg-bg-hover text-text-primary font-medium"
                          : "text-text-secondary hover:bg-bg-hover/60 hover:text-text-primary"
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
                            className="w-full rounded bg-bg-primary px-1.5 py-0.5 text-xs text-text-primary focus:outline-none"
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
                            <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{conv.title}</span>
                          </button>
                          <div className="hidden items-center gap-0.5 group-hover:flex">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(conv.id);
                                setEditTitle(conv.title);
                              }}
                              className="rounded p-1 hover:bg-white/10"
                              title="Rename"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onArchiveConversation(conv.id)}
                              className="rounded p-1 hover:bg-white/10"
                              title="Archive"
                            >
                              <Archive className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteConversation(conv.id)}
                              className="rounded p-1 hover:bg-white/10 hover:text-rose-400"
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
            </div>
          ) : null
        )}

        {conversations.length === 0 && (
          <p className="px-2 py-4 text-xs text-text-secondary">No conversations yet.</p>
        )}
      </div>

      {/* Bottom: Workspace selector, Settings, Help, User profile */}
      <div className="border-t border-border-subtle p-2.5 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <select
            value={activeWorkspaceId || ""}
            onChange={(e) => setActiveWorkspaceId(e.target.value)}
            aria-label="Workspace selector"
            className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-bg-card px-2 py-1.5 text-xs text-text-primary focus:outline-none"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setCreatingWs(!creatingWs)}
            className="rounded-lg border border-border-subtle bg-bg-card p-1.5 text-text-secondary hover:text-text-primary"
            title="New workspace"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {creatingWs && (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="Workspace name"
              className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-bg-primary px-2 py-1 text-xs focus:outline-none"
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
              className="rounded-lg bg-violet-600 px-2 py-1 text-xs font-medium text-white"
            >
              Add
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1">
            <NavLink
              to="/settings"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Settings</span>
            </NavLink>
            <button
              type="button"
              onClick={onOpenHelp}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Help</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-rose-400"
            title={`Sign out (${user?.email || ""})`}
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>

        {user && (
          <div className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs text-text-secondary">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-[11px] font-semibold text-violet-300">
              {user.full_name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-text-primary">{user.full_name}</div>
              <div className="truncate text-[11px]">{user.email}</div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

