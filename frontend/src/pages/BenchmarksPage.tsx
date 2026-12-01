import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Loader2, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { BenchmarkRun, ModelInfo } from "@/types";

interface BenchmarkPromptForm {
  title: string;
  category: string;
  prompt: string;
  expected_substrings: string;
}

const DEFAULT_SUITE: BenchmarkPromptForm[] = [
  {
    title: "Simple Extraction",
    category: "extraction",
    prompt: "Extract the dates and product names from: 'Release v2.1 ships on 2026-04-12 and v2.2 on 2026-06-01.'",
    expected_substrings: "2026-04-12, 2026-06-01",
  },
  {
    title: "Routine Summarization",
    category: "summarization",
    prompt: "Summarise in 3 bullet points why connection pooling improves database latency.",
    expected_substrings: "connection, latency",
  },
  {
    title: "Algorithmic Coding",
    category: "coding",
    prompt: "Write a Python thread-safe LRU cache with O(1) get and put operations and type annotations.",
    expected_substrings: "def , class ",
  },
];

export const BenchmarksPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { activeWorkspaceId } = useAppStore();
  const [name, setName] = useState("Cost vs Quality Evaluation");
  const [baselineId, setBaselineId] = useState("");
  const [prompts, setPrompts] = useState<BenchmarkPromptForm[]>(DEFAULT_SUITE);
  const [editPromptsOpen, setEditPromptsOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: runs = [] } = useQuery<BenchmarkRun[]>({
    queryKey: ["benchmarks", activeWorkspaceId],
    queryFn: () =>
      apiFetch<BenchmarkRun[]>(
        `/benchmarks?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const { data: availableModels = [] } = useQuery<ModelInfo[]>({
    queryKey: ["models", "available"],
    queryFn: () => apiFetch<ModelInfo[]>("/models?available_only=true"),
  });

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRunning(true);
    try {
      await apiFetch("/benchmarks/run", {
        method: "POST",
        body: JSON.stringify({
          name,
          workspace_id: activeWorkspaceId,
          baseline_model_id: baselineId || null,
          prompts: prompts.map((p) => ({
            title: p.title,
            category: p.category,
            prompt: p.prompt,
            expected_substrings: p.expected_substrings
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          })),
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ["benchmarks"] });
      await queryClient.invalidateQueries({ queryKey: ["analytics"] });
    } catch (err: any) {
      setError(err.message || "Benchmark execution failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <AppLayout title="Quality & Cost Benchmarks">
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div>
          <h2 className="text-xl font-semibold">Live Benchmark Runner</h2>
          <p className="text-xs text-text-secondary">
            Executes real prompts through ROUTEX Auto Routing side-by-side against your strongest baseline model. Measures actual cost, savings, latency, and task-specific quality criteria.
          </p>
        </div>

        <form
          onSubmit={handleRun}
          className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-text-secondary">Benchmark Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-text-secondary">Baseline Model</label>
              <select
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              >
                <option value="">Auto-select strongest available</option>
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name} ({m.tier})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={running || prompts.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
              >
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                <span>
                  {running ? "Executing live comparison..." : `Run ${prompts.length}-Prompt Benchmark`}
                </span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditPromptsOpen(!editPromptsOpen)}
            className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
          >
            {editPromptsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>Customize Benchmark Prompts ({prompts.length})</span>
          </button>

          {editPromptsOpen && (
            <div className="space-y-3 border-t border-border-subtle pt-3">
              {prompts.map((item, idx) => (
                <div key={idx} className="rounded-xl border border-border-subtle bg-bg-primary p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={item.title}
                      onChange={(e) => {
                        const copy = [...prompts];
                        copy[idx].title = e.target.value;
                        setPrompts(copy);
                      }}
                      placeholder="Task title"
                      className="flex-1 rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs"
                    />
                    <input
                      type="text"
                      value={item.category}
                      onChange={(e) => {
                        const copy = [...prompts];
                        copy[idx].category = e.target.value;
                        setPrompts(copy);
                      }}
                      placeholder="Category"
                      className="w-32 rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setPrompts(prompts.filter((_, i) => i !== idx))}
                      className="p-1 text-text-secondary hover:text-rose-400"
                      title="Remove prompt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={item.prompt}
                    onChange={(e) => {
                      const copy = [...prompts];
                      copy[idx].prompt = e.target.value;
                      setPrompts(copy);
                    }}
                    placeholder="Benchmark prompt..."
                    className="w-full rounded-lg border border-border-subtle bg-bg-card p-2 text-xs"
                  />
                  <input
                    type="text"
                    value={item.expected_substrings}
                    onChange={(e) => {
                      const copy = [...prompts];
                      copy[idx].expected_substrings = e.target.value;
                      setPrompts(copy);
                    }}
                    placeholder="Expected keywords/criteria (comma-separated, optional)"
                    className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setPrompts([
                    ...prompts,
                    { title: "Custom Task", category: "general", prompt: "", expected_substrings: "" },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-3 py-1.5 text-xs hover:bg-bg-hover"
              >
                <Plus className="h-3.5 w-3.5" /> Add Prompt
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
        </form>

        <div className="space-y-4">
          {runs.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-8 text-center text-xs text-text-secondary">
              <Sparkles className="mx-auto mb-2 h-6 w-6 text-violet-400" />
              No benchmark runs yet. Connect at least one provider and run a live comparison above.
            </div>
          ) : (
            runs.map((run) => (
              <div
                key={run.id}
                className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{run.name}</h3>
                    <p className="text-[11px] text-text-secondary">
                      Baseline: {run.summary_json.baseline_model || "—"} · Method:{" "}
                      {run.summary_json.evaluation_method || "structural"}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">Baseline Cost</span>
                    <strong className="font-mono">${run.summary_json.baseline_total_cost_usd ?? 0}</strong>
                  </div>
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">ROUTEX Cost</span>
                    <strong className="font-mono text-cyan-300">${run.summary_json.routed_total_cost_usd ?? 0}</strong>
                  </div>
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">Cost Saved</span>
                    <strong className="font-mono text-emerald-400">
                      ${run.summary_json.cost_saved_usd ?? 0} ({run.summary_json.cost_savings_pct ?? 0}%)
                    </strong>
                  </div>
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">ROUTEX Quality</span>
                    <strong>{run.summary_json.avg_routed_quality_score ?? 0}</strong>
                  </div>
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">Quality Diff</span>
                    <strong className="text-cyan-300">{run.summary_json.quality_gap ?? 0}</strong>
                  </div>
                  <div className="rounded-xl bg-bg-primary p-2.5">
                    <span className="block text-[10px] uppercase text-text-secondary">Avg Latency</span>
                    <strong>{run.summary_json.avg_routed_latency_ms ?? 0} ms</strong>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border-subtle text-text-secondary">
                      <tr>
                        <th className="py-2 pr-3">Prompt</th>
                        <th className="py-2 pr-3">Routed Model</th>
                        <th className="py-2 pr-3">Routed Cost</th>
                        <th className="py-2 pr-3">Baseline Cost</th>
                        <th className="py-2 pr-3">Latency (R / B)</th>
                        <th className="py-2">Quality (R / B)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle/50">
                      {run.results_json.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-3 font-medium">{row.title}</td>
                          <td className="py-2 pr-3">
                            {row.routed_model} <span className="text-text-secondary">({row.routed_tier})</span>
                          </td>
                          <td className="py-2 pr-3 font-mono">${row.routed_cost_usd}</td>
                          <td className="py-2 pr-3 font-mono">${row.baseline_cost_usd}</td>
                          <td className="py-2 pr-3">
                            {row.routed_latency_ms} / {row.baseline_latency_ms} ms
                          </td>
                          <td className="py-2">
                            {row.routed_quality_score} / {row.baseline_quality_score}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AppLayout>
  );
};
