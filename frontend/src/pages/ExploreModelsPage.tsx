import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cpu,
  Plus,
  RefreshCw,
  ServerOff,
  XCircle,
} from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import type { ModelInfo, ModelProviderInfo } from "@/types";

export const ExploreModelsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [testingId, setTestingId] = useState<string | null>(null);
  const [editingModel, setEditingModel] = useState<ModelInfo | null>(null);
  const [inPrice, setInPrice] = useState("");
  const [outPrice, setOutPrice] = useState("");
  const [editTier, setEditTier] = useState<"local" | "balanced" | "premium">("balanced");
  const [editQualityPrior, setEditQualityPrior] = useState("0.8");
  const [editContextWindow, setEditContextWindow] = useState("32768");
  const [configuringProvider, setConfiguringProvider] = useState<ModelProviderInfo | null>(null);
  const [provBaseUrl, setProvBaseUrl] = useState("");
  const [provApiKey, setProvApiKey] = useState("");
  const [provSaving, setProvSaving] = useState(false);
  const [addingModel, setAddingModel] = useState(false);
  const [newModel, setNewModel] = useState({
    provider_id: "",
    model_identifier: "",
    display_name: "",
    tier: "balanced",
    input_price_per_1m: "0",
    output_price_per_1m: "0",
  });

  const { data: providers = [], isLoading: loadingProviders } = useQuery<ModelProviderInfo[]>({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ModelProviderInfo[]>("/providers"),
  });

  const { data: models = [], isLoading: loadingModels } = useQuery<ModelInfo[]>({
    queryKey: ["models", "all"],
    queryFn: () => apiFetch<ModelInfo[]>("/models"),
  });

  const handleTestProvider = async (id: string) => {
    setTestingId(id);
    try {
      await apiFetch(`/providers/${id}/test`, { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
    } finally {
      setTestingId(null);
    }
  };

  const handleRefreshAll = async () => {
    setTestingId("all");
    try {
      await apiFetch("/providers?refresh=true");
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleProvider = async (p: ModelProviderInfo) => {
    await apiFetch(`/providers/${p.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !p.is_enabled }),
    });
    await queryClient.invalidateQueries({ queryKey: ["providers"] });
    await queryClient.invalidateQueries({ queryKey: ["models"] });
  };

  const handleSaveProviderConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configuringProvider) return;
    setProvSaving(true);
    try {
      await apiFetch(`/providers/${configuringProvider.id}/credentials`, {
        method: "POST",
        body: JSON.stringify({
          base_url: provBaseUrl.trim() || undefined,
          api_key: provApiKey.trim() ? provApiKey.trim() : undefined,
        }),
      });
      setProvApiKey("");
      setConfiguringProvider(null);
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
    } finally {
      setProvSaving(false);
    }
  };

  const handleToggleModel = async (m: ModelInfo) => {
    await apiFetch(`/models/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !m.is_enabled }),
    });
    queryClient.invalidateQueries({ queryKey: ["models"] });
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;
    await apiFetch(`/models/${editingModel.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        tier: editTier,
        quality_score_prior: parseFloat(editQualityPrior) || editingModel.quality_score_prior,
        context_window: parseInt(editContextWindow, 10) || editingModel.context_window,
        input_price_per_1m: parseFloat(inPrice) || 0,
        output_price_per_1m: parseFloat(outPrice) || 0,
      }),
    });
    setEditingModel(null);
    queryClient.invalidateQueries({ queryKey: ["models"] });
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/models", {
      method: "POST",
      body: JSON.stringify({
        provider_id: newModel.provider_id || providers[0]?.id,
        model_identifier: newModel.model_identifier,
        display_name: newModel.display_name,
        tier: newModel.tier,
        input_price_per_1m: parseFloat(newModel.input_price_per_1m) || 0,
        output_price_per_1m: parseFloat(newModel.output_price_per_1m) || 0,
      }),
    });
    setAddingModel(false);
    setNewModel({
      provider_id: "",
      model_identifier: "",
      display_name: "",
      tier: "balanced",
      input_price_per_1m: "0",
      output_price_per_1m: "0",
    });
    queryClient.invalidateQueries({ queryKey: ["models"] });
  };

  return (
    <AppLayout title="Explore Models & Providers">
      <div className="mx-auto max-w-6xl space-y-8 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Model Providers</h2>
            <p className="text-xs text-text-secondary">
              API keys are stored securely on the backend via environment variables and are never exposed to the browser.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={testingId !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-card px-3.5 py-2 text-xs font-medium hover:bg-bg-hover"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testingId === "all" ? "animate-spin" : ""}`} />
              <span>Check All Connections</span>
            </button>
            <button
              type="button"
              onClick={() => setAddingModel(!addingModel)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Register Model</span>
            </button>
          </div>
        </div>

        {/* Providers Grid */}
        {loadingProviders ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-2xl bg-bg-card" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {providers.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-4"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">{p.display_name}</span>
                    {p.status === "connected" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" /> Connected
                      </span>
                    ) : p.status === "not_configured" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/20 px-2.5 py-0.5 text-[11px] text-text-secondary">
                        <ServerOff className="h-3 w-3" /> Not Configured
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] text-amber-300">
                        <XCircle className="h-3 w-3" /> {p.status}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-text-secondary">{p.base_url}</p>
                  {p.api_key_env_var && !p.api_key_configured && (
                    <p className="mt-2 text-[11px] text-amber-300">
                      Set <code>{p.api_key_env_var}</code> in backend environment to enable.
                    </p>
                  )}
                  {p.last_error && p.status !== "connected" && (
                    <p className="mt-2 line-clamp-2 text-[11px] text-text-secondary">{p.last_error}</p>
                  )}
                </div>
                <div className="mt-4 flex justify-between items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleProvider(p)}
                    className={`rounded-lg px-2.5 py-1 text-xs ${
                      p.is_enabled
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-neutral-500/20 text-text-secondary"
                    }`}
                  >
                    {p.is_enabled ? "Enabled" : "Disabled"}
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfiguringProvider(p);
                        setProvBaseUrl(p.base_url);
                        setProvApiKey("");
                      }}
                      className="rounded-lg border border-border-subtle px-2.5 py-1 text-xs hover:bg-bg-hover"
                    >
                      Configure
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTestProvider(p.id)}
                      disabled={testingId === p.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 py-1 text-xs hover:bg-bg-hover"
                    >
                      <RefreshCw className={`h-3 w-3 ${testingId === p.id ? "animate-spin" : ""}`} />
                      <span>Test</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {addingModel && (
          <form
            onSubmit={handleAddModel}
            className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold">Add Custom Model to Registry</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={newModel.provider_id || providers[0]?.id || ""}
                onChange={(e) => setNewModel({ ...newModel, provider_id: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Model identifier (e.g. llama3.1:8b)"
                value={newModel.model_identifier}
                onChange={(e) => setNewModel({ ...newModel, model_identifier: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Display name"
                value={newModel.display_name}
                onChange={(e) => setNewModel({ ...newModel, display_name: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
              <select
                value={newModel.tier}
                onChange={(e) => setNewModel({ ...newModel, tier: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              >
                <option value="local">Local Tier</option>
                <option value="balanced">Balanced Tier</option>
                <option value="premium">Premium Tier</option>
              </select>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Input $/1M tokens"
                value={newModel.input_price_per_1m}
                onChange={(e) => setNewModel({ ...newModel, input_price_per_1m: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Output $/1M tokens"
                value={newModel.output_price_per_1m}
                onChange={(e) => setNewModel({ ...newModel, output_price_per_1m: e.target.value })}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingModel(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-black"
              >
                Save Model
              </button>
            </div>
          </form>
        )}

        {/* Models Table */}
        <div className="space-y-3">
          <h2 className="text-xl font-semibold">Model Capability & Pricing Registry</h2>
          {loadingModels ? (
            <div className="h-48 animate-pulse rounded-2xl bg-bg-card" />
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border-subtle bg-bg-sidebar text-text-secondary">
                  <tr>
                    <th className="px-4 py-3 font-medium">Model</th>
                    <th className="px-4 py-3 font-medium">Tier</th>
                    <th className="px-4 py-3 font-medium">Capabilities</th>
                    <th className="px-4 py-3 font-medium">Context</th>
                    <th className="px-4 py-3 font-medium">Input / Output ($/1M)</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/60">
                  {models.map((m) => (
                    <tr key={m.id} className="hover:bg-bg-hover/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Cpu className="h-4 w-4 text-cyan-400" />
                          <div>
                            <div className="font-medium text-text-primary">{m.display_name}</div>
                            <div className="font-mono text-[11px] text-text-secondary">
                              {m.provider_display_name} · {m.model_identifier}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-white/10 px-2 py-0.5 uppercase text-[10px] font-medium text-violet-300">
                          {m.tier}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {m.capabilities.map((cap) => (
                            <span
                              key={cap}
                              className="rounded bg-bg-primary px-1.5 py-0.5 text-[10px] text-text-secondary"
                            >
                              {cap}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {(m.context_window / 1000).toFixed(0)}k
                      </td>
                      <td className="px-4 py-3 font-mono text-text-primary">
                        ${m.input_price_per_1m.toFixed(2)} / ${m.output_price_per_1m.toFixed(2)}
                      </td>
                      <td className="px-4 py-3">
                        {m.is_available ? (
                          <span className="text-emerald-400">Available</span>
                        ) : (
                          <span className="text-text-secondary">Unavailable</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingModel(m);
                            setInPrice(String(m.input_price_per_1m));
                            setOutPrice(String(m.output_price_per_1m));
                            setEditTier(m.tier);
                            setEditQualityPrior(String(m.quality_score_prior));
                            setEditContextWindow(String(m.context_window));
                          }}
                          className="rounded-lg border border-border-subtle px-2 py-1 hover:bg-bg-hover"
                        >
                          Configure
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleModel(m)}
                          className={`rounded-lg px-2 py-1 ${
                            m.is_enabled
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-neutral-500/20 text-text-secondary"
                          }`}
                        >
                          {m.is_enabled ? "Enabled" : "Disabled"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {configuringProvider && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <form
              onSubmit={handleSaveProviderConfig}
              className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4"
            >
              <h3 className="text-sm font-semibold">
                Configure Provider — {configuringProvider.display_name}
              </h3>
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Endpoint Base URL</label>
                <input
                  type="url"
                  required
                  value={provBaseUrl}
                  onChange={(e) => setProvBaseUrl(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs font-mono"
                />
              </div>
              {configuringProvider.api_key_env_var && (
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">
                    API Key ({configuringProvider.api_key_env_var})
                  </label>
                  <input
                    type="password"
                    value={provApiKey}
                    onChange={(e) => setProvApiKey(e.target.value)}
                    placeholder={
                      configuringProvider.api_key_configured
                        ? "Configured on server (leave blank to keep)"
                        : "Enter API key (kept server-side only)"
                    }
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                  />
                  <p className="mt-1 text-[11px] text-text-secondary">
                    Sent directly to the backend over POST and never returned to the browser.
                  </p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfiguringProvider(null)}
                  className="rounded-lg px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={provSaving}
                  className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-black disabled:opacity-50"
                >
                  {provSaving ? "Testing..." : "Save & Test Connection"}
                </button>
              </div>
            </form>
          </div>
        )}

        {editingModel && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <form
              onSubmit={handleSavePricing}
              className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 space-y-4"
            >
              <h3 className="text-sm font-semibold">Configure Model — {editingModel.display_name}</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Tier</label>
                  <select
                    value={editTier}
                    onChange={(e) => setEditTier(e.target.value as "local" | "balanced" | "premium")}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                  >
                    <option value="local">Local</option>
                    <option value="balanced">Balanced</option>
                    <option value="premium">Premium</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Quality Prior (0–1)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={editQualityPrior}
                    onChange={(e) => setEditQualityPrior(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Context Window (tokens)</label>
                <input
                  type="number"
                  min="512"
                  value={editContextWindow}
                  onChange={(e) => setEditContextWindow(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Input Price ($/1M)</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={inPrice}
                    onChange={(e) => setInPrice(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Output Price ($/1M)</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={outPrice}
                    onChange={(e) => setOutPrice(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingModel(null)}
                  className="rounded-lg px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-black"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppLayout>
  );
};

