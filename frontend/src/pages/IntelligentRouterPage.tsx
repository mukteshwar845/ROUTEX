import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Cpu, GitBranch, Layers, Play, ShieldCheck, Split } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { ModelPreference, RoutingDecisionRecord } from "@/types";

const STAGES = [
  { title: "1. Analyze Request", desc: "Complexity score (0–100), category, depth, capabilities" },
  { title: "2. Split Subtasks", desc: "Decompose multi-part requests into independent subtasks" },
  { title: "3. Select Model", desc: "Pick cheapest available model meeting policy & quality" },
  { title: "4. Execute & Stream", desc: "Run via provider adapter with circuit breaker & SSE" },
  { title: "5. Verify & Escalate", desc: "Validate structure/completeness; escalate up if needed" },
];

export const IntelligentRouterPage: React.FC = () => {
  const { activeWorkspaceId } = useAppStore();
  const [prompt, setPrompt] = useState(
    "Summarise this report, extract important dates, and recommend a strategy."
  );
  const [pref, setPref] = useState<ModelPreference>("auto");
  const [preview, setPreview] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const { data: recentDecisions = [] } = useQuery<RoutingDecisionRecord[]>({
    queryKey: ["routing-decisions", activeWorkspaceId, "preview"],
    queryFn: () =>
      apiFetch<RoutingDecisionRecord[]>(
        `/router/decisions?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}&limit=8`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetch("/router/preview", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          workspace_id: activeWorkspaceId,
          model_preference: pref,
        }),
      });
      setPreview(res);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppLayout title="Intelligent Router">
      <div className="mx-auto max-w-6xl space-y-8 p-6">
        <div>
          <h2 className="text-xl font-semibold">Five-Stage Intelligent Routing Pipeline</h2>
          <p className="text-xs text-text-secondary">
            Inspect how ROUTEX evaluates complexity, splits multi-part prompts, selects the most cost-effective model, and enforces quality escalation.
          </p>
        </div>

        {/* 5-Stage Pipeline */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          {STAGES.map((st) => (
            <div
              key={st.title}
              className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-1.5"
            >
              <div className="text-xs font-semibold text-cyan-300">{st.title}</div>
              <p className="text-[11px] leading-4 text-text-secondary">{st.desc}</p>
            </div>
          ))}
        </div>

        {/* Dry-Run Analyzer */}
        <form
          onSubmit={handleSimulate}
          className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-violet-400" />
              Live Routing Decision Simulator
            </h3>
            <select
              value={pref}
              onChange={(e) => setPref(e.target.value as ModelPreference)}
              className="rounded-lg border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs"
            >
              <option value="auto">Auto Routing</option>
              <option value="local">Local Tier</option>
              <option value="balanced">Balanced Tier</option>
              <option value="premium">Premium Tier</option>
            </select>
          </div>

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter any prompt to inspect ROUTEX's complexity score, subtasks, and model selection..."
            className="w-full rounded-xl border border-border-subtle bg-bg-primary p-3 text-sm focus:border-violet-500 focus:outline-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{loading ? "Analyzing..." : "Analyze & Preview Route"}</span>
            </button>
          </div>
        </form>

        {preview && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase text-text-secondary">
                <Layers className="h-4 w-4 text-cyan-400" /> Request Analysis
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-3xl font-bold text-text-primary">
                  {preview.analysis.complexity_score}
                  <span className="text-sm font-normal text-text-secondary">/100</span>
                </span>
                <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-xs text-violet-300">
                  {preview.analysis.task_category}
                </span>
              </div>
              <div className="space-y-1 text-xs text-text-secondary">
                <div>Reasoning Depth: <strong className="text-text-primary">{preview.analysis.reasoning_depth}</strong></div>
                <div>Estimated Input: <strong className="text-text-primary">{preview.analysis.context_tokens_est} tokens</strong></div>
                <div>Expected Output: <strong className="text-text-primary">{preview.analysis.expected_output_tokens_est} tokens</strong></div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {preview.analysis.required_capabilities.map((c: string) => (
                    <span key={c} className="rounded bg-bg-primary px-1.5 py-0.5 text-[11px]">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase text-text-secondary">
                <Cpu className="h-4 w-4 text-emerald-400" /> Model Selection
              </div>
              {preview.selected_model ? (
                <>
                  <div className="text-lg font-semibold text-text-primary">
                    {preview.selected_model.display_name}
                  </div>
                  <div className="text-xs text-text-secondary space-y-1">
                    <div>
                      Tier: <span className="uppercase text-cyan-300 font-medium">{preview.selected_model.tier}</span> ·{" "}
                      Provider: <strong className="text-text-primary">{preview.selected_model.provider_name}</strong>
                    </div>
                    <div>
                      Est. Cost:{" "}
                      <strong className="text-emerald-400">
                        ${preview.selected_model.estimated_cost_usd.toFixed(6)}
                      </strong>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-xs text-amber-300">
                  No connected model currently available for target tier ({preview.target_tier}). Connect Ollama or configure a cloud API key in Explore Models.
                </div>
              )}
              <p className="text-xs text-text-secondary border-t border-border-subtle/60 pt-2">
                {preview.routing_reason}
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase text-text-secondary">
                <Split className="h-4 w-4 text-violet-400" /> Multi-Part Task Splitting
              </div>
              {preview.subtasks?.length > 0 ? (
                <div className="space-y-2">
                  {preview.subtasks.map((st: any) => (
                    <div
                      key={st.index}
                      className="rounded-xl border border-border-subtle bg-bg-primary p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-text-primary truncate pr-2">{st.title}</span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 uppercase text-[10px] text-cyan-300">
                          {st.recommended_tier}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-text-secondary">
                        {st.task_category} · Complexity {st.complexity_score}/100
                        {st.depends_on?.length > 0 && ` · Depends on #${st.depends_on.join(",")}`}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-text-secondary">
                  Single cohesive request — executed without splitting overhead.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Recent Routing Decisions */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            Recent Production Decision Traces
          </h3>
          {recentDecisions.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-6 text-xs text-text-secondary">
              No routing decisions recorded yet. Start a conversation to view real execution traces.
            </div>
          ) : (
            <div className="space-y-2">
              {recentDecisions.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-card px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-text-primary">{d.prompt_preview}</div>
                    <div className="mt-0.5 text-[11px] text-text-secondary">{d.routing_reason}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-bg-primary px-2 py-0.5">{d.task_category}</span>
                    <ArrowRight className="h-3 w-3 text-text-secondary" />
                    <span className="rounded bg-violet-500/20 px-2 py-0.5 text-violet-300">
                      {d.selected_model_name || "N/A"} ({d.selected_tier})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
};

