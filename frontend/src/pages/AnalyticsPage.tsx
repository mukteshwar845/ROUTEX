import React, { useMemo, useState } from "react";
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
import {
  Activity,
  ArrowDownRight,
  Clock,
  Coins,
  Cpu,
  DollarSign,
  GitBranch,
  Layers,
  RefreshCw,
  TrendingDown,
  Zap,
} from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import type { AnalyticsOverview } from "@/types";

const TIER_META: Record<string, { label: string; color: string; badgeClass: string }> = {
  local: {
    label: "Local",
    color: "#06B6D4",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/25",
  },
  balanced: {
    label: "Balanced",
    color: "#8B5CF6",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/25",
  },
  premium: {
    label: "Premium",
    color: "#F59E0B",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/25",
  },
  split: {
    label: "Split",
    color: "#10B981",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  },
};

const TIME_WINDOWS = [
  { value: 7, label: "7D" },
  { value: 30, label: "30D" },
  { value: 90, label: "90D" },
];

function formatUsd(val: number, decimals = 4): string {
  if (!Number.isFinite(val)) return "$0.0000";
  return `$${val.toFixed(decimals)}`;
}

function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return "0";
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return val.toLocaleString();
}

const SpendTooltip: React.FC<{ active?: boolean; payload?: any[]; label?: string }> = ({
  active,
  payload,
  label,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  const saved = Math.max(0, (row?.baseline_cost_usd ?? 0) - (row?.actual_cost_usd ?? 0));
  return (
    <div className="rounded-xl border border-[#3A3A3A] bg-[#171717]/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur">
      <div className="mb-1.5 font-medium text-[#F5F5F5]">{label}</div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            ROUTEX Cost
          </span>
          <span className="font-mono font-medium text-[#F5F5F5]">
            {formatUsd(row?.actual_cost_usd ?? 0, 5)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Always-Premium
          </span>
          <span className="font-mono text-[#A1A1AA]">
            {formatUsd(row?.baseline_cost_usd ?? 0, 5)}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-[#2E2E2E] pt-1">
          <span className="text-emerald-400">Saved</span>
          <span className="font-mono font-medium text-emerald-300">{formatUsd(saved, 5)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-[#71717A]">
          <span>Requests</span>
          <span>{row?.requests ?? 0}</span>
        </div>
      </div>
    </div>
  );
};

const TokenTooltip: React.FC<{ active?: boolean; payload?: any[]; label?: string }> = ({
  active,
  payload,
  label,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-xl border border-[#3A3A3A] bg-[#171717]/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur">
      <div className="mb-1.5 font-mono text-[11px] font-medium text-[#F5F5F5]">{label}</div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            Input
          </span>
          <span className="font-mono text-[#F5F5F5]">
            {(row?.input_tokens ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            Output
          </span>
          <span className="font-mono text-[#F5F5F5]">
            {(row?.output_tokens ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-[#2E2E2E] pt-1 text-[11px] text-[#71717A]">
          <span>Executions</span>
          <span>{row?.executions ?? 0}</span>
        </div>
      </div>
    </div>
  );
};

export const AnalyticsPage: React.FC = () => {
  const { activeWorkspaceId } = useAppStore();
  const [days, setDays] = useState(30);

  const { data, isLoading, isFetching, refetch } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics", activeWorkspaceId, days],
    queryFn: () =>
      apiFetch<AnalyticsOverview>(
        `/analytics/overview?workspace_id=${encodeURIComponent(activeWorkspaceId || "")}&days=${days}`
      ),
    enabled: Boolean(activeWorkspaceId),
  });

  const derived = useMemo(() => {
    if (!data) return null;
    const inputPct =
      data.total_tokens > 0 ? Math.round((data.total_input_tokens / data.total_tokens) * 100) : 0;
    const outputPct = data.total_tokens > 0 ? 100 - inputPct : 0;
    const escalationRate =
      data.total_requests > 0
        ? ((data.escalation_count / data.total_requests) * 100).toFixed(1)
        : "0.0";
    const splitRate =
      data.total_requests > 0
        ? ((data.split_count / data.total_requests) * 100).toFixed(1)
        : "0.0";
    const blendedPer1M =
      data.total_tokens > 0 ? (data.total_cost_usd / data.total_tokens) * 1_000_000 : 0;
    const totalTierCount = data.tier_distribution.reduce((acc, t) => acc + t.count, 0);

    return {
      inputPct,
      outputPct,
      escalationRate,
      splitRate,
      blendedPer1M,
      totalTierCount,
    };
  }, [data]);

  return (
    <AppLayout title="Cost & Performance Analytics">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Structured Header */}
        <header className="flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-[#F5F5F5]">
              Cost &amp; Performance Analytics
            </h1>
            <p className="text-sm text-[#A1A1AA]">
              Real-time token consumption, routing efficiency, and savings vs. the always-premium baseline.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <div className="inline-flex rounded-xl border border-[#333333] bg-[#262626] p-1">
              {TIME_WINDOWS.map((w) => {
                const active = days === w.value;
                return (
                  <button
                    key={w.value}
                    type="button"
                    onClick={() => setDays(w.value)}
                    className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-[#F5F5F5] text-[#171717] shadow-sm"
                        : "text-[#A1A1AA] hover:text-[#F5F5F5]"
                    }`}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#383838] bg-[#262626] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#2E2E2E] disabled:opacity-50 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        {isLoading || !data || !derived ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-32 animate-pulse rounded-2xl border border-[#323232] bg-[#262626]"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="h-80 animate-pulse rounded-2xl border border-[#323232] bg-[#262626] lg:col-span-2" />
              <div className="h-80 animate-pulse rounded-2xl border border-[#323232] bg-[#262626]" />
            </div>
          </div>
        ) : (
          <>
            {/* Primary KPI Cards */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* Total Requests */}
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-5 transition hover:border-[#444444]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Total Requests</span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                    <Activity className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                  {data.total_requests.toLocaleString()}
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-[#71717A]">
                  <span>{data.split_count} split</span>
                  <span>·</span>
                  <span>{data.escalation_count} escalated</span>
                </div>
              </div>

              {/* Total AI Spend */}
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-5 transition hover:border-[#444444]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Total AI Spend</span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
                    <DollarSign className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 font-mono text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                  {formatUsd(data.total_cost_usd, 4)}
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-[#71717A]">
                  <span>Measured {formatUsd(data.measured_cost_usd, 4)}</span>
                  <span>·</span>
                  <span>Est {formatUsd(data.estimated_cost_usd, 4)}</span>
                </div>
              </div>

              {/* Estimated Savings */}
              <div className="rounded-2xl border border-emerald-500/25 bg-[#262626] p-5 transition hover:border-emerald-500/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Cost Savings</span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-300">
                    <TrendingDown className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                    {formatUsd(data.estimated_savings_usd, 4)}
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    <ArrowDownRight className="h-3 w-3" />
                    {data.estimated_savings_pct}%
                  </span>
                </div>
                <div className="mt-2 text-[11px] text-[#71717A]">
                  Always-premium baseline: {formatUsd(data.always_premium_baseline_cost_usd, 4)}
                </div>
              </div>

              {/* Avg Cost & Latency */}
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-5 transition hover:border-[#444444]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Avg Cost / Request</span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-300">
                    <Coins className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 font-mono text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                  {formatUsd(data.cost_per_request_usd, 5)}
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-[#71717A]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {Math.round(data.avg_latency_ms)} ms avg
                  </span>
                  <span>·</span>
                  <span>{formatCompactNumber(data.total_tokens)} tokens</span>
                </div>
              </div>
            </section>

            {/* Secondary Efficiency Strip */}
            <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#A1A1AA]">Token Split (Input / Output)</span>
                  <span className="font-mono text-[#F5F5F5]">
                    {formatCompactNumber(data.total_tokens)} total
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1B1B1B]">
                  <div
                    className="bg-violet-500 transition-all"
                    style={{ width: `${derived.inputPct}%` }}
                  />
                  <div
                    className="bg-cyan-400 transition-all"
                    style={{ width: `${derived.outputPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#71717A]">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-violet-500" />
                    Input {formatCompactNumber(data.total_input_tokens)} ({derived.inputPct}%)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" />
                    Output {formatCompactNumber(data.total_output_tokens)} ({derived.outputPct}%)
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-4 flex items-center justify-between">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[#A1A1AA]">Routing Intelligence</div>
                  <div className="text-sm font-semibold text-[#F5F5F5]">
                    {derived.splitRate}% split · {derived.escalationRate}% escalated
                  </div>
                  <div className="text-[11px] text-[#71717A]">
                    Adaptive task decomposition &amp; quality fallback
                  </div>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-300">
                  <GitBranch className="h-4 w-4" />
                </div>
              </div>

              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-4 flex items-center justify-between">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[#A1A1AA]">Blended Rate</div>
                  <div className="font-mono text-sm font-semibold text-[#F5F5F5]">
                    {formatUsd(derived.blendedPer1M, 3)} / 1M tokens
                  </div>
                  <div className="text-[11px] text-[#71717A]">
                    Effective rate across all routed tiers ({days}d window)
                  </div>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                  <Zap className="h-4 w-4" />
                </div>
              </div>
            </section>

            {/* Main Charts: Daily Spend + Tier Distribution */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Daily Spending vs Baseline */}
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-5 lg:col-span-2">
                <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F5F5F5]">
                      Daily Spend vs. Always-Premium Baseline
                    </h2>
                    <p className="text-[11px] text-[#71717A]">
                      Lower cyan curve reflects real savings achieved by intelligent routing
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-[#A1A1AA]">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-cyan-400" />
                      ROUTEX Actual
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      Baseline
                    </span>
                  </div>
                </div>

                {data.daily_spending.length === 0 ? (
                  <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#343434] bg-[#1E1E1E]/60 text-xs text-[#71717A]">
                    <Layers className="h-5 w-5 text-[#52525B]" />
                    <span>No recorded spending data yet for this period.</span>
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.daily_spending}>
                        <defs>
                          <linearGradient id="routexActualGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="routexBaselineGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.01} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#303030" vertical={false} />
                        <XAxis
                          dataKey="date"
                          stroke="#71717A"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#71717A"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => `$${Number(v).toFixed(3)}`}
                        />
                        <Tooltip content={<SpendTooltip />} />
                        <Area
                          type="monotone"
                          dataKey="baseline_cost_usd"
                          name="Always-Premium Baseline"
                          stroke="#F59E0B"
                          strokeWidth={1.75}
                          strokeDasharray="4 4"
                          fill="url(#routexBaselineGrad)"
                        />
                        <Area
                          type="monotone"
                          dataKey="actual_cost_usd"
                          name="ROUTEX Actual Cost"
                          stroke="#06B6D4"
                          strokeWidth={2}
                          fill="url(#routexActualGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Tier Distribution */}
              <div className="rounded-2xl border border-[#333333] bg-[#262626] p-5 flex flex-col justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#F5F5F5]">Tier Distribution</h2>
                  <p className="text-[11px] text-[#71717A]">Share of requests routed per tier</p>
                </div>

                {data.total_requests === 0 ? (
                  <div className="my-4 flex h-56 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#343434] bg-[#1E1E1E]/60 text-xs text-[#71717A]">
                    <Cpu className="h-5 w-5 text-[#52525B]" />
                    <span>No routed requests yet.</span>
                  </div>
                ) : (
                  <>
                    <div className="relative h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={data.tier_distribution}
                            dataKey="count"
                            nameKey="tier"
                            innerRadius={52}
                            outerRadius={76}
                            paddingAngle={4}
                            stroke="none"
                          >
                            {data.tier_distribution.map((entry) => (
                              <Cell
                                key={entry.tier}
                                fill={TIER_META[entry.tier]?.color || "#8B5CF6"}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#171717",
                              borderColor: "#3A3A3A",
                              borderRadius: "12px",
                              fontSize: "12px",
                              color: "#F5F5F5",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-lg font-semibold text-[#F5F5F5]">
                          {derived.totalTierCount}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-[#71717A]">
                          routed
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[#303030] pt-3">
                      {data.tier_distribution.map((entry) => {
                        const meta = TIER_META[entry.tier] || {
                          label: entry.tier,
                          color: "#8B5CF6",
                          badgeClass: "",
                        };
                        const pct =
                          derived.totalTierCount > 0
                            ? Math.round((entry.count / derived.totalTierCount) * 100)
                            : 0;
                        return (
                          <div
                            key={entry.tier}
                            className="flex items-center justify-between text-xs"
                          >
                            <span className="flex items-center gap-2 text-[#A1A1AA]">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: meta.color }}
                              />
                              {meta.label}
                            </span>
                            <span className="font-mono text-[#F5F5F5]">
                              {entry.count}{" "}
                              <span className="text-[#71717A]">({pct}%)</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Token Consumption by Model (Chart + Breakdown Table) */}
            <section className="rounded-2xl border border-[#333333] bg-[#262626] p-5 space-y-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#F5F5F5]">
                    Token Consumption by Model
                  </h2>
                  <p className="text-[11px] text-[#71717A]">
                    Execution volume and input/output token distribution across active models
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#A1A1AA]">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-violet-500" />
                    Input Tokens
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" />
                    Output Tokens
                  </span>
                </div>
              </div>

              {data.model_usage.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#343434] bg-[#1E1E1E]/60 text-xs text-[#71717A]">
                  <Coins className="h-5 w-5 text-[#52525B]" />
                  <span>No token usage recorded yet.</span>
                </div>
              ) : (
                <>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.model_usage} barGap={6}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#303030" vertical={false} />
                        <XAxis
                          dataKey="model_identifier"
                          stroke="#71717A"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#71717A"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => formatCompactNumber(Number(v))}
                        />
                        <Tooltip content={<TokenTooltip />} cursor={{ fill: "#2E2E2E", opacity: 0.4 }} />
                        <Bar
                          dataKey="input_tokens"
                          name="Input Tokens"
                          fill="#8B5CF6"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={40}
                        />
                        <Bar
                          dataKey="output_tokens"
                          name="Output Tokens"
                          fill="#06B6D4"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={40}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Model Usage Breakdown Table */}
                  <div className="overflow-x-auto rounded-xl border border-[#303030] bg-[#1E1E1E]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#303030] text-[11px] uppercase tracking-wider text-[#71717A]">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Model</th>
                          <th className="px-4 py-2.5 font-medium">Tier</th>
                          <th className="px-4 py-2.5 font-medium text-right">Executions</th>
                          <th className="px-4 py-2.5 font-medium text-right">Input</th>
                          <th className="px-4 py-2.5 font-medium text-right">Output</th>
                          <th className="px-4 py-2.5 font-medium text-right">Total</th>
                          <th className="px-4 py-2.5 font-medium text-right">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B2B2B]">
                        {data.model_usage.map((m) => {
                          const meta = TIER_META[m.tier] || {
                            label: m.tier,
                            color: "#8B5CF6",
                            badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/25",
                          };
                          const share =
                            data.total_tokens > 0
                              ? Math.round((m.total_tokens / data.total_tokens) * 100)
                              : 0;
                          return (
                            <tr key={m.model_identifier} className="hover:bg-[#252525] transition">
                              <td className="px-4 py-2.5 font-mono text-[11px] text-[#F5F5F5]">
                                {m.model_identifier}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                                >
                                  {meta.label}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-[#A1A1AA]">
                                {m.executions.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-[#A1A1AA]">
                                {m.input_tokens.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-[#A1A1AA]">
                                {m.output_tokens.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-medium text-[#F5F5F5]">
                                {m.total_tokens.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#2E2E2E]">
                                    <div
                                      className="h-full rounded-full bg-cyan-400"
                                      style={{ width: `${share}%` }}
                                    />
                                  </div>
                                  <span className="w-8 font-mono text-[11px] text-[#A1A1AA]">
                                    {share}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </AppLayout>
  );
};
