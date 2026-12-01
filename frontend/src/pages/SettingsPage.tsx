import React, { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { ModelPreference, UserPreferences } from "@/types";

export const SettingsPage: React.FC = () => {
  const { user, preferences, setPreferences, setAuth, token } = useAppStore();
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [theme, setTheme] = useState<"dark" | "light">(preferences.theme);
  const [defaultPref, setDefaultPref] = useState<ModelPreference>(
    preferences.default_model_preference
  );
  const [showMeta, setShowMeta] = useState(preferences.show_routing_metadata);
  const [optOutLogs, setOptOutLogs] = useState(preferences.privacy_opt_out_logs);
  const [customInstructions, setCustomInstructions] = useState(
    preferences.custom_instructions || ""
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setFullName(user?.full_name || "");
    setTheme(preferences.theme);
    setDefaultPref(preferences.default_model_preference);
    setShowMeta(preferences.show_routing_metadata);
    setOptOutLogs(preferences.privacy_opt_out_logs);
    setCustomInstructions(preferences.custom_instructions || "");
  }, [user, preferences]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim() && fullName.trim() !== user?.full_name) {
      const updatedUser = await apiFetch<any>(
        `/users/me?full_name=${encodeURIComponent(fullName.trim())}`,
        { method: "PATCH" }
      );
      setAuth(token, updatedUser);
    }

    const updatedPrefs = await apiFetch<UserPreferences>("/settings", {
      method: "PATCH",
      body: JSON.stringify({
        theme,
        default_model_preference: defaultPref,
        show_routing_metadata: showMeta,
        privacy_opt_out_logs: optOutLogs,
        custom_instructions: customInstructions || null,
      }),
    });
    setPreferences(updatedPrefs);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <AppLayout title="Settings">
      <div className="mx-auto max-w-3xl p-6">
        <form onSubmit={handleSave} className="space-y-6">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
            <h2 className="text-base font-semibold">Account Profile</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Email</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ""}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary/50 px-3 py-2 text-sm text-text-secondary"
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
            <h2 className="text-base font-semibold">Appearance & AI Preferences</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Theme</label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as "dark" | "light")}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
                >
                  <option value="dark">Dark (Default)</option>
                  <option value="light">Light</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Default Routing Mode</label>
                <select
                  value={defaultPref}
                  onChange={(e) => setDefaultPref(e.target.value as ModelPreference)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
                >
                  <option value="auto">Auto — Recommended</option>
                  <option value="local">Local Model</option>
                  <option value="balanced">Balanced Model</option>
                  <option value="premium">Premium Model</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-text-secondary">Custom System Instructions</label>
              <textarea
                rows={3}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Optional instructions included in every conversation..."
                className="w-full rounded-xl border border-border-subtle bg-bg-primary p-3 text-sm"
              />
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={showMeta}
                  onChange={(e) => setShowMeta(e.target.checked)}
                />
                Show routing badge and cost metadata on assistant messages
              </label>
              <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={optOutLogs}
                  onChange={(e) => setOptOutLogs(e.target.checked)}
                />
                Minimize prompt previews stored in audit logs
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                <Check className="h-3.5 w-3.5" /> Saved
              </span>
            )}
            <button
              type="submit"
              className="rounded-xl bg-white px-5 py-2 text-sm font-medium text-black hover:bg-neutral-200 transition"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
};

