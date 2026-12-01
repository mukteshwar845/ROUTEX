import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Coins, DollarSign, TrendingDown } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { AnalyticsOverview } from "@/types";

const TIER_COLORS: Record<string, string> = {
  local: "#06B6D4",
  balanced: "#8B5CF6",
  premium: "#F59E0B",
  split: "#10B981",
};

export const AnalyticsPage: React.FC = () => {
  const { activeWorkspaceId } = useAppStore();
  const [days, setDays] = useState(30);

  const { data, isLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics", activeWorkspaceId, days],
    queryFn: () =>
      apiFetch<AnalyticsOverview>(
        `/analytics/overview?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}&days=${days}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const statCards = data
    ? [
        {
          label: "Total Requests",
          value: data.total_requests.toLocaleString(),
          sub: `${data.escalation_count} escalated · ${data.split_count} split`,
          icon: Activity,
        },
        {
          label: "Total AI Cost",
          value: `$${data.total_cost_usd.toFixed(4)}`,
          sub: `Measured: $${data.measured_cost_usd.toFixed(4)} · Est: $${data.estimated_cost_usd.toFixed(4)}`,
          icon: DollarSign,
        },
        {
          label: "Estimated Savings vs Always-Premium",
          value: `$${data.estimated_savings_usd.toFixed(4)} (${data.estimated_savings_pct}%)`,
          sub: `Baseline cost: $${data.always_premium_baseline_cost_usd.toFixed(4)}`,
          icon: TrendingDown,
        },
        {
          label: "Cost Per Request / Tokens",
          value: `$${data.cost_per_request_usd.toFixed(5)}`,
          sub: `${data.total_tokens.toLocaleString()} total tokens`,
          icon: Coins,
        },
      ]
    : [];

  return (
    <AppLayout title="Cost & Performance Analytics">
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Cost Tracking & Token Analytics</h2>
            <p className="text-xs text-text-secondary">
              Calculated directly from stored model executions and configured token pricing. Savings compare against the workspace&apos;s always-premium baseline.
            </p>
          </div>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-xl border border-border-subtle bg-bg-card px-3 py-1.5 text-xs"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>

        {isLoading || !data ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-bg-card" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {statCards.map((c) => {
                const Icon = c.icon;
                return (
                  <div
                    key={c.label}
                    className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs text-text-secondary">
                      <span>{c.label}</span>
                      <Icon className="h-4 w-4 text-cyan-400" />
                    </div>
                    <div className="text-xl font-semibold text-text-primary">{c.value}</div>
                    <div className="text-[11px] text-text-secondary">{c.sub}</div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Daily Spending vs Baseline */}
              <div className="lg:col-span-2 rounded-2xl border border-border-subtle bg-bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Daily Spending vs Always-Premium Baseline (USD)</h3>
                {data.daily_spending.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-xs text-text-secondary">
                    No recorded spending data yet for this period.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.daily_spending}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                        <XAxis dataKey="date" stroke="#a0a0a0" fontSize={11} />
                        <YAxis stroke="#a0a0a0" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#171717",
                            borderColor: "#3a3a3a",
                            fontSize: "12px",
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="baseline_cost_usd"
                          name="Always-Premium Baseline"
                          stroke="#F59E0B"
                          fill="#F59E0B"
                          fillOpacity={0.12}
                        />
                        <Area
                          type="monotone"
                          dataKey="actual_cost_usd"
                          name="ROUTEX Actual Cost"
                          stroke="#06B6D4"
                          fill="#06B6D4"
                          fillOpacity={0.25}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Tier Distribution */}
              <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
                <h3 className="mb-4 text-sm font-semibold">Tier Distribution</h3>
                {data.total_requests === 0 ? (
                  <div className="flex h-60 items-center justify-center text-xs text-text-secondary">
                    No routed requests yet.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.tier_distribution}
                          dataKey="count"
                          nameKey="tier"
                          innerRadius={50}
                          outerRadius={80}
                          paddingAngle={4}
                        >
                          {data.tier_distribution.map((entry) => (
                            <Cell
                              key={entry.tier}
                              fill={TIER_COLORS[entry.tier] || "#8B5CF6"}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#171717",
                            borderColor: "#3a3a3a",
                            fontSize: "12px",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Model Usage & Tokens */}
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
              <h3 className="mb-4 text-sm font-semibold">Token Consumption by Model</h3>
              {data.model_usage.length === 0 ? (
                <div className="py-8 text-center text-xs text-text-secondary">
                  No token usage recorded yet.
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.model_usage}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis dataKey="model_identifier" stroke="#a0a0a0" fontSize={11} />
                      <YAxis stroke="#a0a0a0" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#171717",
                          borderColor: "#3a3a3a",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="input_tokens" name="Input Tokens" fill="#8B5CF6" />
                      <Bar dataKey="output_tokens" name="Output Tokens" fill="#06B6D4" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
};

