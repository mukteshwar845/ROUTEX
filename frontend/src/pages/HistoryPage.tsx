import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { RoutingDecisionRecord } from "@/types";

export const HistoryPage: React.FC = () => {
  const { activeWorkspaceId } = useAppStore();
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState("");
  const [escalatedOnly, setEscalatedOnly] = useState(false);

  const { data: decisions = [], isLoading } = useQuery<RoutingDecisionRecord[]>({
    queryKey: ["history", activeWorkspaceId, search, tier, escalatedOnly],
    queryFn: () => {
      const params = new URLSearchParams({
        workspace_id: activeWorkspaceId || "",
        limit: "100",
      });
      if (search) params.set("q", search);
      if (tier) params.set("tier", tier);
      if (escalatedOnly) params.set("escalated_only", "true");
      return apiFetch<RoutingDecisionRecord[]>(`/router/decisions?${params.toString()}`);
    },
    enabled: Boolean(activeWorkspaceId),
  });

  return (
    <AppLayout title="Request & Routing History">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Routing Decision & Execution Logs</h2>
            <p className="text-xs text-text-secondary">
              Auditable history of complexity analyses, model executions, token counts, costs, and quality evaluations.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-text-secondary" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search prompt preview, category, or model..."
              className="w-full rounded-xl border border-border-subtle bg-bg-card py-2 pl-9 pr-3 text-xs focus:border-violet-500 focus:outline-none"
            />
          </div>
          <select
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            className="rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-xs"
          >
            <option value="">All Tiers</option>
            <option value="local">Local</option>
            <option value="balanced">Balanced</option>
            <option value="premium">Premium</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={escalatedOnly}
              onChange={(e) => setEscalatedOnly(e.target.checked)}
              className="rounded border-border-subtle"
            />
            Escalated only
          </label>
        </div>

        {isLoading ? (
          <div className="h-56 animate-pulse rounded-2xl bg-bg-card" />
        ) : decisions.length === 0 ? (
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-8 text-center text-xs text-text-secondary">
            No matching routing logs found.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-subtle bg-bg-sidebar text-text-secondary">
                <tr>
                  <th className="px-4 py-3 font-medium">Prompt</th>
                  <th className="px-4 py-3 font-medium">Category / Score</th>
                  <th className="px-4 py-3 font-medium">Selected Model</th>
                  <th className="px-4 py-3 font-medium">Tokens</th>
                  <th className="px-4 py-3 font-medium">Cost</th>
                  <th className="px-4 py-3 font-medium">Latency</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/60">
                {decisions.map((d) => {
                  const totalTokens = d.executions.reduce((s, e) => s + (e.total_tokens || 0), 0);
                  const totalCost = d.executions.reduce((s, e) => s + (e.cost_usd || 0), 0);
                  return (
                    <tr key={d.id} className="hover:bg-bg-hover/40">
                      <td className="max-w-[260px] truncate px-4 py-3 font-medium text-text-primary">
                        {d.prompt_preview}
                      </td>
                      <td className="px-4 py-3">
                        <span>{d.task_category}</span>{" "}
                        <span className="text-text-secondary">({d.complexity_score}/100)</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-text-primary">{d.selected_model_name || "—"}</span>{" "}
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-violet-300">
                          {d.selected_tier}
                        </span>
                        {d.escalated && (
                          <span className="ml-1 text-[10px] text-amber-400">
                            (Esc ×{d.escalation_count})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono">{totalTokens}</td>
                      <td className="px-4 py-3 font-mono">${totalCost.toFixed(6)}</td>
                      <td className="px-4 py-3">{Math.round(d.total_latency_ms)} ms</td>
                      <td className="px-4 py-3 capitalize">{d.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppLayout>
  );
};

