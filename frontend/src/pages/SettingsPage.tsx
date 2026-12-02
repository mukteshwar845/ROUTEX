import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  LogOut,
  Moon,
  Palette,
  Pencil,
  Plus,
  Shield,
  Sparkles,
  Sun,
  User as UserIcon,
  XCircle,
} from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { ModelPreference, UserPreferences, Workspace } from "@/types";

type SettingsTab = "profile" | "ai" | "appearance" | "workspaces" | "security";

interface ToastMsg {
  id: number;
  type: "success" | "error";
  text: string;
}

const ROUTING_MODES: Array<{
  value: ModelPreference;
  title: string;
  desc: string;
}> = [
  {
    value: "auto",
    title: "Auto — Recommended",
    desc: "Intelligently routes each prompt to the lowest-cost capable model.",
  },
  {
    value: "local",
    title: "Local Model",
    desc: "Prefer private on-device Ollama models whenever available.",
  },
  {
    value: "balanced",
    title: "Balanced Model",
    desc: "Fast, cost-efficient cloud models for everyday tasks.",
  },
  {
    value: "premium",
    title: "Premium Model",
    desc: "Frontier reasoning and complex coding models.",
  },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}> = ({ checked, onChange, label, description }) => (
  <div className="flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-bg-primary/60 px-4 py-3">
    <div className="min-w-0">
      <div className="text-xs font-medium text-text-primary">{label}</div>
      <div className="mt-0.5 text-[11px] text-text-secondary">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
        checked ? "bg-violet-500" : "bg-[#3A3A3A]"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
          checked ? "translate-x-4.5" : "translate-x-1"
        }`}
      />
    </button>
  </div>
);

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    token,
    workspaces,
    activeWorkspaceId,
    preferences,
    setAuth,
    setWorkspaces,
    setActiveWorkspaceId,
    setPreferences,
    setTheme: applyTheme,
    logout,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const pushToast = (type: ToastMsg["type"], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  };

  // Profile state
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [savingProfile, setSavingProfile] = useState(false);

  // AI & Appearance & Privacy state
  const [theme, setTheme] = useState<"dark" | "light">(preferences.theme);
  const [defaultPref, setDefaultPref] = useState<ModelPreference>(
    preferences.default_model_preference
  );
  const [showMeta, setShowMeta] = useState(preferences.show_routing_metadata);
  const [streamResponses, setStreamResponses] = useState(preferences.stream_responses);
  const [optOutLogs, setOptOutLogs] = useState(preferences.privacy_opt_out_logs);
  const [customInstructions, setCustomInstructions] = useState(
    preferences.custom_instructions || ""
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Workspaces state
  const [newWsName, setNewWsName] = useState("");
  const [creatingWs, setCreatingWs] = useState(false);
  const [editingWsId, setEditingWsId] = useState<string | null>(null);
  const [editingWsName, setEditingWsName] = useState("");

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user?.full_name || "");
    setTheme(preferences.theme);
    setDefaultPref(preferences.default_model_preference);
    setShowMeta(preferences.show_routing_metadata);
    setStreamResponses(preferences.stream_responses);
    setOptOutLogs(preferences.privacy_opt_out_logs);
    setCustomInstructions(preferences.custom_instructions || "");
  }, [user, preferences]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      pushToast("error", "Full name cannot be empty.");
      return;
    }
    setSavingProfile(true);
    try {
      const updatedUser = await apiFetch<any>(
        `/users/me?full_name=${encodeURIComponent(fullName.trim())}`,
        { method: "PATCH" }
      );
      setAuth(token, updatedUser);
      pushToast("success", "Profile updated.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const persistPreferences = async (overrides: Partial<UserPreferences> = {}) => {
    setSavingPrefs(true);
    try {
      const payload = {
        theme: overrides.theme ?? theme,
        default_model_preference: overrides.default_model_preference ?? defaultPref,
        show_routing_metadata: overrides.show_routing_metadata ?? showMeta,
        stream_responses: overrides.stream_responses ?? streamResponses,
        privacy_opt_out_logs: overrides.privacy_opt_out_logs ?? optOutLogs,
        custom_instructions:
          overrides.custom_instructions !== undefined
            ? overrides.custom_instructions
            : customInstructions.trim() || null,
      };
      const updatedPrefs = await apiFetch<UserPreferences>("/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setPreferences(updatedPrefs);
      pushToast("success", "Preferences saved.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSelectTheme = async (nextTheme: "dark" | "light") => {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    await persistPreferences({ theme: nextTheme });
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const ws = await apiFetch<Workspace>("/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: newWsName.trim() }),
      });
      const list = await apiFetch<Workspace[]>("/workspaces");
      setWorkspaces(list);
      setActiveWorkspaceId(ws.id);
      setNewWsName("");
      pushToast("success", `Workspace "${ws.name}" created.`);
    } catch (err: any) {
      pushToast("error", err.message || "Failed to create workspace.");
    } finally {
      setCreatingWs(false);
    }
  };

  const handleRenameWorkspace = async (wsId: string) => {
    if (!editingWsName.trim()) return;
    try {
      await apiFetch<Workspace>(`/workspaces/${wsId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editingWsName.trim() }),
      });
      const list = await apiFetch<Workspace[]>("/workspaces");
      setWorkspaces(list);
      setEditingWsId(null);
      pushToast("success", "Workspace renamed.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to rename workspace.");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch("/users/me/password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      pushToast("success", "Password updated successfully.");
    } catch (err: any) {
      setPasswordError(err.message || "Failed to update password.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    logout();
    navigate("/login");
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<any> }> = [
    { id: "profile", label: "Profile", icon: UserIcon },
    { id: "ai", label: "AI & Routing", icon: Cpu },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "workspaces", label: "Workspaces", icon: Layers },
    { id: "security", label: "Security & Privacy", icon: Shield },
  ];

  return (
    <AppLayout title="Settings & Profile">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {/* Toast stack */}
        {toasts.length > 0 && (
          <div className="fixed right-4 top-16 z-50 flex flex-col gap-2 max-w-sm">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg backdrop-blur ${
                  t.type === "success"
                    ? "border-emerald-500/30 bg-[#1c2a24] text-emerald-200"
                    : "border-rose-500/30 bg-[#2a1c20] text-rose-200"
                }`}
              >
                {t.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                )}
                <span>{t.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Subtitle */}
        <div className="border-b border-border-subtle pb-4">
          <p className="text-sm text-text-secondary">
            Manage your account, AI routing defaults, appearance, workspaces, and security.
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-border-subtle/70 pb-3">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-bg-card text-text-primary border border-border-subtle shadow-sm"
                    : "text-text-secondary hover:bg-bg-hover/60 hover:text-text-primary"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Profile */}
        {activeTab === "profile" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-subtle bg-bg-card p-5">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-violet-500/20 text-lg font-semibold text-violet-300 ring-1 ring-violet-500/30">
                  {(user?.full_name || "R").slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div className="text-base font-semibold text-text-primary">
                    {user?.full_name || "ROUTEX User"}
                  </div>
                  <div className="text-xs text-text-secondary">{user?.email || "—"}</div>
                  {user?.created_at && (
                    <div className="mt-1 text-[11px] text-text-secondary">
                      Member since {new Date(user.created_at).toLocaleDateString()}
                    </div>
                  )}
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Active Account
              </span>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4"
            >
              <h2 className="text-sm font-semibold text-text-primary">Personal Information</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3.5 py-2 text-sm text-text-primary focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Email Address
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user?.email || ""}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary/50 px-3.5 py-2 text-sm text-text-secondary cursor-not-allowed"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50 transition"
                >
                  {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Profile</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 2: AI & Routing */}
        {activeTab === "ai" && (
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-6">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Default Routing Mode</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Choose the default model selection strategy for new conversations.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ROUTING_MODES.map((mode) => {
                  const selected = defaultPref === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => setDefaultPref(mode.value)}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? "border-violet-500/60 bg-violet-500/10"
                          : "border-border-subtle bg-bg-primary/50 hover:bg-bg-hover/60"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                          {mode.title}
                        </div>
                        <p className="mt-1 text-[11px] text-text-secondary">{mode.desc}</p>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-violet-400" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-text-primary">
                  Custom System Instructions
                </label>
                <span className="text-[11px] text-text-secondary">
                  {customInstructions.length} / 4000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={4000}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Optional instructions included in every conversation (e.g. preferred coding style, conciseness, output format)..."
                className="w-full rounded-xl border border-border-subtle bg-bg-primary p-3 text-sm text-text-primary placeholder:text-text-secondary focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div className="space-y-3">
              <ToggleSwitch
                checked={showMeta}
                onChange={setShowMeta}
                label="Show routing badge and cost trace"
                description="Display selected model, complexity score, token count, and cost breakdown on assistant messages."
              />
              <ToggleSwitch
                checked={streamResponses}
                onChange={setStreamResponses}
                label="Stream responses in real time"
                description="Receive tokens progressively via Server-Sent Events as models generate output."
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={savingPrefs}
                onClick={() => persistPreferences()}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50 transition"
              >
                {savingPrefs && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save AI Preferences</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: Appearance */}
        {activeTab === "appearance" && (
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Interface Theme</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Select your preferred visual appearance across ROUTEX.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectTheme("dark")}
                className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
                  theme === "dark"
                    ? "border-violet-500/60 bg-violet-500/10"
                    : "border-border-subtle bg-bg-primary/50 hover:bg-bg-hover/60"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#212121] border border-[#3A3A3A] text-violet-300">
                    <Moon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-text-primary">Dark Theme</div>
                    <div className="text-xs text-text-secondary">Recommended low-glare workspace</div>
                  </div>
                </div>
                {theme === "dark" && <Check className="h-4 w-4 text-violet-400" />}
              </button>

              <button
                type="button"
                onClick={() => handleSelectTheme("light")}
                className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
                  theme === "light"
                    ? "border-violet-500/60 bg-violet-500/10"
                    : "border-border-subtle bg-bg-primary/50 hover:bg-bg-hover/60"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-neutral-300 text-amber-500">
                    <Sun className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-text-primary">Light Theme</div>
                    <div className="text-xs text-text-secondary">High-contrast daylight surface</div>
                  </div>
                </div>
                {theme === "light" && <Check className="h-4 w-4 text-violet-400" />}
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: Workspaces */}
        {activeTab === "workspaces" && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateWorkspace}
              className="rounded-2xl border border-border-subtle bg-bg-card p-5 flex flex-wrap items-center gap-3"
            >
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="Create a new workspace (e.g. Engineering, Research)..."
                className="min-w-[220px] flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3.5 py-2 text-xs text-text-primary focus:border-violet-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingWs}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
              >
                {creatingWs ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>Create Workspace</span>
              </button>
            </form>

            <div className="rounded-2xl border border-border-subtle bg-bg-card divide-y divide-border-subtle/70">
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspaceId;
                const isEditing = editingWsId === ws.id;
                return (
                  <div
                    key={ws.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-2 max-w-sm">
                          <input
                            type="text"
                            value={editingWsName}
                            onChange={(e) => setEditingWsName(e.target.value)}
                            className="flex-1 rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1 text-xs text-text-primary"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameWorkspace(ws.id)}
                            className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-black"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingWsId(null)}
                            className="rounded-lg px-2 py-1 text-xs text-text-secondary hover:bg-bg-hover"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-text-primary">{ws.name}</span>
                          {isActive && (
                            <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                              Active
                            </span>
                          )}
                        </div>
                      )}
                      <div className="mt-0.5 font-mono text-[11px] text-text-secondary">
                        {ws.slug}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveWorkspaceId(ws.id);
                            pushToast("success", `Switched to "${ws.name}".`);
                          }}
                          className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs hover:bg-bg-hover"
                        >
                          Switch
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWsId(ws.id);
                          setEditingWsName(ws.name);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-2.5 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                      >
                        <Pencil className="h-3 w-3" /> Rename
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 5: Security & Privacy */}
        {activeTab === "security" && (
          <div className="space-y-6">
            <form
              onSubmit={handleChangePassword}
              className="rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-text-primary">Change Password</h2>
                  <p className="text-xs text-text-secondary">
                    Use a strong password of at least 8 characters.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswords(!showPasswords)}
                  className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary"
                >
                  {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showPasswords ? "Hide" : "Show"}</span>
                </button>
              </div>

              {passwordError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
                  {passwordError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Current Password</label>
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">New Password</label>
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Confirm Password</label>
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
                >
                  {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Update Password</span>
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4">
              <h2 className="text-sm font-semibold text-text-primary">Privacy &amp; Session</h2>
              <ToggleSwitch
                checked={optOutLogs}
                onChange={(val) => {
                  setOptOutLogs(val);
                  persistPreferences({ privacy_opt_out_logs: val });
                }}
                label="Minimize prompt previews in audit logs"
                description="Reduces stored prompt preview metadata for privacy-sensitive workspaces."
              />

              <div className="flex items-center justify-between border-t border-border-subtle pt-4">
                <div>
                  <div className="text-xs font-medium text-text-primary">Active Session</div>
                  <div className="text-[11px] text-text-secondary">
                    Sign out of ROUTEX on this browser and revoke your session token.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
};
