import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Sliders, Trash2 } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { RoutingRule } from "@/types";

export const RulesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useAppStore();
  const [creating, setCreating] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    local_max_complexity: 34,
    balanced_max_complexity: 69,
    daily_budget_usd: "",
    monthly_budget_usd: "",
    max_escalations: 2,
    min_quality_score: 0.65,
    enable_task_splitting: true,
    force_tier: "",
  });
  const [error, setError] = useState<string | null>(null);

  const { data: rules = [] } = useQuery<RoutingRule[]>({
    queryKey: ["routing-rules", activeWorkspaceId],
    queryFn: () =>
      apiFetch<RoutingRule[]>(
        `/routing-rules?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = {
      name: form.name,
      description: form.description || null,
      local_max_complexity: Number(form.local_max_complexity),
      balanced_max_complexity: Number(form.balanced_max_complexity),
      daily_budget_usd: form.daily_budget_usd ? Number(form.daily_budget_usd) : null,
      monthly_budget_usd: form.monthly_budget_usd ? Number(form.monthly_budget_usd) : null,
      max_escalations: Number(form.max_escalations),
      min_quality_score: Number(form.min_quality_score),
      enable_task_splitting: form.enable_task_splitting,
      force_tier: form.force_tier || null,
    };
    try {
      if (editingRuleId) {
        await apiFetch(`/routing-rules/${editingRuleId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(
          `/routing-rules?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}`,
          { method: "POST", body: JSON.stringify(payload) }
        );
      }
      setCreating(false);
      setEditingRuleId(null);
      setForm({
        name: "",
        description: "",
        local_max_complexity: 34,
        balanced_max_complexity: 69,
        daily_budget_usd: "",
        monthly_budget_usd: "",
        max_escalations: 2,
        min_quality_score: 0.65,
        enable_task_splitting: true,
        force_tier: "",
      });
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
    } catch (err: any) {
      setError(err.message || "Failed to save rule.");
    }
  };

  const handleStartEdit = (rule: RoutingRule) => {
    setEditingRuleId(rule.id);
    setForm({
      name: rule.name,
      description: rule.description || "",
      local_max_complexity: rule.local_max_complexity,
      balanced_max_complexity: rule.balanced_max_complexity,
      daily_budget_usd: rule.daily_budget_usd !== null ? String(rule.daily_budget_usd) : "",
      monthly_budget_usd: rule.monthly_budget_usd !== null ? String(rule.monthly_budget_usd) : "",
      max_escalations: rule.max_escalations,
      min_quality_score: rule.min_quality_score,
      enable_task_splitting: rule.enable_task_splitting,
      force_tier: rule.force_tier || "",
    });
    setCreating(true);
    setError(null);
  };

  const handleToggle = async (rule: RoutingRule) => {
    await apiFetch(`/routing-rules/${rule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !rule.is_enabled }),
    });
    queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/routing-rules/${id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
  };

  return (
    <AppLayout title="Routing Rules & Policies">
      <div className="mx-auto max-w-5xl space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Routing Thresholds & Budget Policies</h2>
            <p className="text-xs text-text-secondary">
              Configure complexity tier cutoffs, automatic escalation limits, task splitting, and spending caps per workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingRuleId(null);
              setCreating(!creating);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Routing Rule</span>
          </button>
        </div>

        {creating && (
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold">
              {editingRuleId ? "Edit Routing Policy" : "Create Routing Policy"}
            </h3>
            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                placeholder="Rule name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Description (optional)"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Local Max Complexity (0–100)</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={form.local_max_complexity}
                  onChange={(e) => setForm({ ...form, local_max_complexity: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Balanced Max Complexity (0–100)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.balanced_max_complexity}
                  onChange={(e) => setForm({ ...form, balanced_max_complexity: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Daily Budget Cap (USD, optional)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.daily_budget_usd}
                  onChange={(e) => setForm({ ...form, daily_budget_usd: e.target.value })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Monthly Budget Cap (USD, optional)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.monthly_budget_usd}
                  onChange={(e) => setForm({ ...form, monthly_budget_usd: e.target.value })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Max Escalations (0–5)</label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={form.max_escalations}
                  onChange={(e) => setForm({ ...form, max_escalations: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Min Quality Threshold (0–1)</label>
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  max={1}
                  value={form.min_quality_score}
                  onChange={(e) => setForm({ ...form, min_quality_score: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-text-secondary">Force Tier Override</label>
                <select
                  value={form.force_tier}
                  onChange={(e) => setForm({ ...form, force_tier: e.target.value })}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                >
                  <option value="">None (Dynamic Auto Routing)</option>
                  <option value="local">Force Local</option>
                  <option value="balanced">Force Balanced</option>
                  <option value="premium">Force Premium</option>
                </select>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={form.enable_task_splitting}
                onChange={(e) => setForm({ ...form, enable_task_splitting: e.target.checked })}
              />
              Enable automatic multi-part task splitting
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-white px-4 py-1.5 text-xs font-medium text-black"
              >
                Save Rule
              </button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {rules.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-border-subtle bg-bg-card p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-cyan-400" />
                  <span className="text-sm font-semibold">{r.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      r.is_enabled
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-neutral-500/20 text-text-secondary"
                    }`}
                  >
                    {r.is_enabled ? "Active" : "Disabled"}
                  </span>
                </div>
                {r.description && <p className="text-xs text-text-secondary">{r.description}</p>}
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-text-secondary">
                  <span>Local ≤ {r.local_max_complexity}</span>
                  <span>Balanced ≤ {r.balanced_max_complexity}</span>
                  <span>Max Escalations: {r.max_escalations}</span>
                  <span>Min Quality: {r.min_quality_score}</span>
                  <span>Splitting: {r.enable_task_splitting ? "On" : "Off"}</span>
                  {r.daily_budget_usd !== null && <span>Daily Cap: ${r.daily_budget_usd}</span>}
                  {r.monthly_budget_usd !== null && <span>Monthly Cap: ${r.monthly_budget_usd}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStartEdit(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-2.5 py-1.5 text-xs hover:bg-bg-hover"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleToggle(r)}
                  className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs hover:bg-bg-hover"
                >
                  {r.is_enabled ? "Disable" : "Enable"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-hover hover:text-rose-400"
                  title="Delete rule"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppLayout>
  );
};

