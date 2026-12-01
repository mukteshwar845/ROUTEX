import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  Loader2,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Terminal,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { apiFetch } from "@/lib/api";
import type { ModelInfo, ModelProviderInfo } from "@/types";

type ProviderUIState =
  | "connected"
  | "not_configured"
  | "connection_failed"
  | "unavailable"
  | "disabled"
  | "testing";

interface ToastItem {
  id: number;
  type: "success" | "error" | "info";
  message: string;
}

const PROVIDER_META: Record<
  string,
  {
    short: string;
    description: string;
    docsHint: string;
    accentClass: string;
  }
> = {
  openai: {
    short: "OA",
    description: "GPT-4o and GPT-4o mini for balanced and frontier reasoning.",
    docsHint: "Requires an OpenAI API key with chat completions access.",
    accentClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  },
  anthropic: {
    short: "AN",
    description: "Claude 3.7 Sonnet and 3.5 Haiku for coding and deep analysis.",
    docsHint: "Requires an Anthropic Console API key.",
    accentClass: "bg-amber-500/15 text-amber-300 border-amber-500/25",
  },
  gemini: {
    short: "GM",
    description: "Gemini 2.5 Pro and 2.0 Flash with 1M-token context windows.",
    docsHint: "Requires a Google AI Studio / Gemini API key.",
    accentClass: "bg-blue-500/15 text-blue-300 border-blue-500/25",
  },
  openrouter: {
    short: "OR",
    description: "Unified gateway to Llama 3.3 and open-weight cloud models.",
    docsHint: "Requires an OpenRouter API key.",
    accentClass: "bg-violet-500/15 text-violet-300 border-violet-500/25",
  },
  ollama: {
    short: "OL",
    description: "Local open-weight models running privately at zero token cost.",
    docsHint: "Connects to your local or LAN Ollama HTTP runtime.",
    accentClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/25",
  },
};

const CAPABILITY_LABELS: Record<string, string> = {
  chat: "Chat",
  code: "Code",
  reasoning: "Reasoning",
  vision: "Vision",
  json_mode: "JSON",
  summarization: "Summary",
  extraction: "Extract",
  classification: "Classify",
  formatting: "Format",
  long_context: "Long Ctx",
};

function getProviderUIState(p: ModelProviderInfo, isTesting: boolean): ProviderUIState {
  if (isTesting) return "testing";
  if (!p.is_enabled || p.status === "disabled") return "disabled";
  if (p.api_key_env_var && !p.api_key_configured) return "not_configured";
  if (p.status === "connected") return "connected";
  if (
    p.last_error &&
    /(401|403|auth|key|invalid|forbidden|failed)/i.test(p.last_error)
  ) {
    return "connection_failed";
  }
  return "unavailable";
}

function getStatusBadge(state: ProviderUIState) {
  switch (state) {
    case "connected":
      return {
        label: "Connected",
        badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
        dotClass: "bg-emerald-400",
        summary: "Credentials verified and ready for intelligent routing.",
      };
    case "not_configured":
      return {
        label: "Setup Required",
        badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/25",
        dotClass: "bg-zinc-400",
        summary: "Connect your API credentials to start using this provider.",
      };
    case "connection_failed":
      return {
        label: "Connection Failed",
        badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/25",
        dotClass: "bg-rose-400",
        summary: "Unable to verify the provider. Review your configuration and try again.",
      };
    case "unavailable":
      return {
        label: "Unavailable",
        badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/25",
        dotClass: "bg-amber-400",
        summary: "ROUTEX could not reach this provider. Check its connection settings.",
      };
    case "disabled":
      return {
        label: "Disabled",
        badgeClass: "bg-zinc-700/30 text-zinc-400 border-zinc-600/30",
        dotClass: "bg-zinc-500",
        summary: "Provider is intentionally disabled and excluded from routing.",
      };
    case "testing":
      return {
        label: "Testing",
        badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/25",
        dotClass: "bg-violet-400 animate-pulse",
        summary: "Verifying provider endpoint and discovering models...",
      };
  }
}

export const ExploreModelsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const registryRef = useRef<HTMLDivElement | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const pushToast = (type: ToastItem["type"], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  // Provider states & menus
  const [testingId, setTestingId] = useState<string | null>(null);
  const [diagnosticsOpenId, setDiagnosticsOpenId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [confirmDisable, setConfirmDisable] = useState<ModelProviderInfo | null>(null);

  // Configure Provider modal
  const [configuringProvider, setConfiguringProvider] = useState<ModelProviderInfo | null>(null);
  const [provBaseUrl, setProvBaseUrl] = useState("");
  const [provApiKey, setProvApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [provSaving, setProvSaving] = useState(false);
  const [provFeedback, setProvFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Add Provider modal
  const [addingProvider, setAddingProvider] = useState(false);
  const [newProvider, setNewProvider] = useState({
    name: "",
    display_name: "",
    provider_type: "openai",
    base_url: "https://api.openai.com/v1",
    api_key_env_var: "",
  });

  // Model Registry filters & pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [filterProvider, setFilterProvider] = useState("all");
  const [filterTier, setFilterTier] = useState("all");
  const [filterAvailability, setFilterAvailability] = useState("all");
  const [sortBy, setSortBy] = useState<"tier" | "price_asc" | "price_desc">("tier");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [expandedCapsId, setExpandedCapsId] = useState<string | null>(null);

  // Add / Configure Model modals
  const [addingModel, setAddingModel] = useState(false);
  const [newModel, setNewModel] = useState({
    provider_id: "",
    model_identifier: "",
    display_name: "",
    tier: "balanced",
    input_price_per_1m: "0",
    output_price_per_1m: "0",
  });
  const [editingModel, setEditingModel] = useState<ModelInfo | null>(null);
  const [inPrice, setInPrice] = useState("");
  const [outPrice, setOutPrice] = useState("");
  const [editTier, setEditTier] = useState<"local" | "balanced" | "premium">("balanced");
  const [editQualityPrior, setEditQualityPrior] = useState("0.8");
  const [editContextWindow, setEditContextWindow] = useState("32768");

  const {
    data: providers = [],
    isLoading: loadingProviders,
    isError: providersError,
    refetch: refetchProviders,
  } = useQuery<ModelProviderInfo[]>({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ModelProviderInfo[]>("/providers"),
  });

  const {
    data: models = [],
    isLoading: loadingModels,
    isError: modelsError,
    refetch: refetchModels,
  } = useQuery<ModelInfo[]>({
    queryKey: ["models", "all"],
    queryFn: () => apiFetch<ModelInfo[]>("/models"),
  });

  // Close modals on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfiguringProvider(null);
        setEditingModel(null);
        setAddingProvider(false);
        setAddingModel(false);
        setConfirmDisable(null);
        setMenuOpenId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Derived summary metrics
  const connectedProvidersCount = providers.filter((p) => p.status === "connected" && p.is_enabled).length;
  const availableModelsCount = models.filter((m) => m.is_available && m.is_enabled).length;
  const localModels = models.filter((m) => m.tier === "local" || m.provider_name === "ollama");
  const ollamaProvider = providers.find((p) => p.provider_type === "ollama" || p.name === "ollama");
  const ollamaInstalledModels = models.filter(
    (m) => m.provider_name === "ollama" && m.is_available
  );

  // Filtered & sorted models
  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = models.filter((m) => {
      if (q) {
        const hit =
          m.display_name.toLowerCase().includes(q) ||
          m.model_identifier.toLowerCase().includes(q) ||
          m.provider_display_name.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (filterProvider !== "all" && m.provider_name !== filterProvider) return false;
      if (filterTier !== "all" && m.tier !== filterTier) return false;
      if (filterAvailability === "available" && !(m.is_available && m.is_enabled)) return false;
      if (filterAvailability === "unavailable" && m.is_available && m.is_enabled) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "price_asc") {
        return a.input_price_per_1m + a.output_price_per_1m - (b.input_price_per_1m + b.output_price_per_1m);
      }
      if (sortBy === "price_desc") {
        return b.input_price_per_1m + b.output_price_per_1m - (a.input_price_per_1m + a.output_price_per_1m);
      }
      const order: Record<string, number> = { local: 0, balanced: 1, premium: 2 };
      return (order[a.tier] ?? 9) - (order[b.tier] ?? 9);
    });

    return list;
  }, [models, searchQuery, filterProvider, filterTier, filterAvailability, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredModels.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedModels = filteredModels.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const openConfigureModal = (p: ModelProviderInfo) => {
    setConfiguringProvider(p);
    setProvBaseUrl(p.base_url);
    setProvApiKey("");
    setShowApiKey(false);
    setProvFeedback(null);
    setMenuOpenId(null);
  };

  const handleTestProvider = async (p: ModelProviderInfo) => {
    setTestingId(p.id);
    try {
      const res = await apiFetch<{ health: { status: string; error?: string; available_models?: string[] } }>(
        `/providers/${p.id}/test`,
        { method: "POST" }
      );
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      if (res.health.status === "connected") {
        pushToast("success", `${p.display_name} connected (${res.health.available_models?.length ?? 0} models detected).`);
      } else {
        pushToast("error", `${p.display_name}: ${res.health.status.replace("_", " ")}`);
      }
    } catch (err: any) {
      pushToast("error", err.message || `Failed to test ${p.display_name}`);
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
      pushToast("info", "Provider connection checks completed.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to refresh provider connections.");
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleProvider = async (p: ModelProviderInfo) => {
    try {
      await apiFetch(`/providers/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: !p.is_enabled }),
      });
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      pushToast("info", `${p.display_name} ${p.is_enabled ? "disabled" : "enabled"}.`);
    } catch (err: any) {
      pushToast("error", err.message || "Failed to update provider state.");
    } finally {
      setConfirmDisable(null);
      setMenuOpenId(null);
    }
  };

  const handleSaveProviderConfig = async (e: React.FormEvent, testOnly = false) => {
    e.preventDefault();
    if (!configuringProvider) return;
    setProvSaving(true);
    setProvFeedback(null);
    try {
      if (testOnly && !provApiKey.trim() && provBaseUrl.trim() === configuringProvider.base_url) {
        const res = await apiFetch<{ health: { status: string; error?: string } }>(
          `/providers/${configuringProvider.id}/test`,
          { method: "POST" }
        );
        await queryClient.invalidateQueries({ queryKey: ["providers"] });
        await queryClient.invalidateQueries({ queryKey: ["models"] });
        setProvFeedback({
          type: res.health.status === "connected" ? "success" : "error",
          text:
            res.health.status === "connected"
              ? "Connection verified successfully."
              : res.health.error || "Unable to verify connection.",
        });
      } else {
        const res = await apiFetch<{ health: { status: string; error?: string } }>(
          `/providers/${configuringProvider.id}/credentials`,
          {
            method: "POST",
            body: JSON.stringify({
              base_url: provBaseUrl.trim() || undefined,
              api_key: provApiKey.trim() ? provApiKey.trim() : undefined,
            }),
          }
        );
        setProvApiKey("");
        await queryClient.invalidateQueries({ queryKey: ["providers"] });
        await queryClient.invalidateQueries({ queryKey: ["models"] });
        if (res.health.status === "connected") {
          setProvFeedback({ type: "success", text: "Configuration saved and connection verified." });
          pushToast("success", `${configuringProvider.display_name} connected.`);
        } else {
          setProvFeedback({
            type: "error",
            text: res.health.error || "Configuration saved, but connection could not be verified.",
          });
        }
      }
    } catch (err: any) {
      setProvFeedback({ type: "error", text: err.message || "Failed to save configuration." });
    } finally {
      setProvSaving(false);
    }
  };

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/providers", {
        method: "POST",
        body: JSON.stringify({
          name: newProvider.name.trim().toLowerCase(),
          display_name: newProvider.display_name.trim(),
          provider_type: newProvider.provider_type,
          base_url: newProvider.base_url.trim(),
          api_key_env_var: newProvider.api_key_env_var.trim() || null,
        }),
      });
      setAddingProvider(false);
      setNewProvider({
        name: "",
        display_name: "",
        provider_type: "openai",
        base_url: "https://api.openai.com/v1",
        api_key_env_var: "",
      });
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
      pushToast("success", "Provider registered.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to create provider.");
    }
  };

  const handleToggleModel = async (m: ModelInfo) => {
    try {
      await apiFetch(`/models/${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: !m.is_enabled }),
      });
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      pushToast("info", `${m.display_name} ${m.is_enabled ? "disabled" : "enabled"}.`);
    } catch (err: any) {
      pushToast("error", err.message || "Failed to update model.");
    }
  };

  const handleSaveModelConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;
    try {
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
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      pushToast("success", "Model configuration updated.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to update model.");
    }
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: newModel.provider_id || providers[0]?.id,
          model_identifier: newModel.model_identifier.trim(),
          display_name: newModel.display_name.trim(),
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
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      pushToast("success", "Model added to registry.");
    } catch (err: any) {
      pushToast("error", err.message || "Failed to register model.");
    }
  };

  const firstCloudProvider = providers.find((p) => p.provider_type !== "ollama") || providers[0];

  return (
    <AppLayout title="Models & Providers">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6">
        {/* Toast Stack */}
        {toasts.length > 0 && (
          <div className="fixed right-4 top-16 z-50 flex flex-col gap-2 max-w-sm">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg backdrop-blur ${
                  t.type === "success"
                    ? "border-emerald-500/30 bg-[#1c2a24] text-emerald-200"
                    : t.type === "error"
                      ? "border-rose-500/30 bg-[#2a1c20] text-rose-200"
                      : "border-border-subtle bg-[#262626] text-[#F5F5F5]"
                }`}
              >
                {t.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : t.type === "error" ? (
                  <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                ) : (
                  <Info className="h-4 w-4 text-violet-400 shrink-0" />
                )}
                <span>{t.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* 1. Structured Page Header */}
        <header className="space-y-5 border-b border-border-subtle pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                Models &amp; Providers
              </h1>
              <p className="text-sm text-[#A1A1AA]">
                Connect AI providers, manage language models, and monitor availability across your ROUTEX infrastructure.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleRefreshAll}
                disabled={testingId !== null}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#3A3A3A] bg-[#262626] px-3.5 text-xs font-medium text-[#F5F5F5] hover:bg-[#2C2C2C] disabled:opacity-50 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingId === "all" ? "animate-spin" : ""}`} />
                <span>Check Connections</span>
              </button>
              <button
                type="button"
                onClick={() => setAddingProvider(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#3A3A3A] bg-[#262626] px-3.5 text-xs font-medium text-[#F5F5F5] hover:bg-[#2C2C2C] transition"
              >
                <Server className="h-3.5 w-3.5 text-violet-400" />
                <span>Add Provider</span>
              </button>
              <button
                type="button"
                onClick={() => setAddingModel(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#F5F5F5] px-3.5 text-xs font-medium text-[#171717] hover:bg-white transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Register Model</span>
              </button>
            </div>
          </div>

          {/* Compact Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#323232] bg-[#262626] px-4 py-3">
              <div className="text-[11px] font-medium text-[#A1A1AA]">Registered Models</div>
              <div className="mt-1 text-xl font-semibold text-[#F5F5F5]">{models.length}</div>
            </div>
            <div className="rounded-xl border border-[#323232] bg-[#262626] px-4 py-3">
              <div className="text-[11px] font-medium text-[#A1A1AA]">Connected Providers</div>
              <div className="mt-1 text-xl font-semibold text-[#F5F5F5]">
                {connectedProvidersCount}
                <span className="ml-1 text-xs font-normal text-[#71717A]">/ {providers.length}</span>
              </div>
            </div>
            <div className="rounded-xl border border-[#323232] bg-[#262626] px-4 py-3">
              <div className="text-[11px] font-medium text-[#A1A1AA]">Available Models</div>
              <div className="mt-1 text-xl font-semibold text-emerald-400">{availableModelsCount}</div>
            </div>
            <div className="rounded-xl border border-[#323232] bg-[#262626] px-4 py-3">
              <div className="text-[11px] font-medium text-[#A1A1AA]">Local Models</div>
              <div className="mt-1 text-xl font-semibold text-cyan-300">{localModels.length}</div>
            </div>
          </div>
        </header>

        {/* 2. Onboarding Banner when zero providers are connected */}
        {!loadingProviders && connectedProvidersCount === 0 && (
          <section className="rounded-2xl border border-violet-500/25 bg-[#262626] p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  <Sparkles className="h-3 w-3" />
                  <span>Setup Progress: 0 of {providers.length} providers connected</span>
                </div>
                <h2 className="text-lg font-semibold text-[#F5F5F5]">
                  Connect your first AI provider
                </h2>
                <p className="text-xs leading-5 text-[#A1A1AA]">
                  Connect a local or cloud-based language model to start intelligent routing with ROUTEX.
                  You can begin privately with Ollama at zero token cost and add cloud providers anytime.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {firstCloudProvider && (
                  <button
                    type="button"
                    onClick={() => openConfigureModal(firstCloudProvider)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#F5F5F5] px-3.5 text-xs font-medium text-[#171717] hover:bg-white transition"
                  >
                    <span>Connect a Cloud Provider</span>
                  </button>
                )}
                {ollamaProvider && (
                  <button
                    type="button"
                    onClick={() => openConfigureModal(ollamaProvider)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#3A3A3A] bg-[#2C2C2C] px-3.5 text-xs font-medium text-[#F5F5F5] hover:bg-[#333333] transition"
                  >
                    <Terminal className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Set Up Ollama</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => registryRef.current?.scrollIntoView({ behavior: "smooth" })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F5] transition"
                >
                  <span>Explore Supported Models</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 3. Provider Cards */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F5]">Providers</h2>
              <p className="text-xs text-[#A1A1AA]">
                Credentials are stored securely on the backend and never exposed to the browser.
              </p>
            </div>
          </div>

          {providersError ? (
            <div className="flex items-center justify-between rounded-2xl border border-rose-500/30 bg-[#262626] p-4 text-xs text-rose-200">
              <span>Failed to load providers from backend.</span>
              <button
                type="button"
                onClick={() => refetchProviders()}
                className="rounded-lg bg-white/10 px-3 py-1.5 hover:bg-white/20"
              >
                Retry
              </button>
            </div>
          ) : loadingProviders ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-48 animate-pulse rounded-2xl border border-[#323232] bg-[#262626]" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {providers.map((p) => {
                const isTesting = testingId === p.id || testingId === "all";
                const uiState = getProviderUIState(p, isTesting);
                const statusInfo = getStatusBadge(uiState);
                const meta = PROVIDER_META[p.provider_type] || {
                  short: p.display_name.slice(0, 2).toUpperCase(),
                  description: "Custom OpenAI-compatible or local model provider.",
                  docsHint: "Verify endpoint URL and credentials.",
                  accentClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/25",
                };
                const providerModelCount = models.filter((m) => m.provider_id === p.id).length;
                const diagOpen = diagnosticsOpenId === p.id;
                const menuOpen = menuOpenId === p.id;

                return (
                  <div
                    key={p.id}
                    className="relative flex flex-col justify-between rounded-2xl border border-[#333333] bg-[#262626] p-5 transition hover:border-[#444444]"
                  >
                    {/* Top: Icon + Name + Status Badge */}
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-semibold ${meta.accentClass}`}
                          >
                            {meta.short}
                          </div>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-[#F5F5F5]">
                              {p.display_name}
                            </h3>
                            <span className="text-[11px] text-[#71717A]">
                              {providerModelCount} {providerModelCount === 1 ? "model" : "models"} registered
                            </span>
                          </div>
                        </div>

                        <span
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusInfo.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
                          {statusInfo.label}
                        </span>
                      </div>

                      {/* Middle: Description + Clean human-readable status summary */}
                      <p className="mt-3.5 text-xs leading-5 text-[#A1A1AA]">{meta.description}</p>
                      <p className="mt-2 text-xs text-[#71717A]">{statusInfo.summary}</p>

                      {/* Expandable Diagnostics */}
                      {diagOpen && (
                        <div className="mt-3 rounded-xl border border-[#343434] bg-[#1E1E1E] p-3 text-[11px] text-[#A1A1AA] space-y-1">
                          <div className="flex justify-between gap-2">
                            <span className="text-[#71717A]">Endpoint</span>
                            <span className="truncate font-mono text-[#F5F5F5]">{p.base_url}</span>
                          </div>
                          {p.api_key_env_var && (
                            <div className="flex justify-between gap-2">
                              <span className="text-[#71717A]">Credential</span>
                              <span>
                                {p.api_key_configured ? "Configured" : `Missing (${p.api_key_env_var})`}
                              </span>
                            </div>
                          )}
                          {p.last_checked_at && (
                            <div className="flex justify-between gap-2">
                              <span className="text-[#71717A]">Last Checked</span>
                              <span>{new Date(p.last_checked_at).toLocaleTimeString()}</span>
                            </div>
                          )}
                          {p.last_error && (
                            <div className="pt-1 border-t border-[#303030] text-amber-300/90 break-words">
                              {p.last_error}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Bottom: Configure, Test Connection, Menu */}
                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#303030] pt-3.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openConfigureModal(p)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2C2C2C] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#353535] transition"
                        >
                          <Wrench className="h-3 w-3 text-[#A1A1AA]" />
                          <span>Configure</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTestProvider(p)}
                          disabled={isTesting}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#383838] px-3 text-xs text-[#A1A1AA] hover:bg-[#2C2C2C] hover:text-[#F5F5F5] disabled:opacity-50 transition"
                        >
                          <RefreshCw className={`h-3 w-3 ${isTesting ? "animate-spin" : ""}`} />
                          <span>Test Connection</span>
                        </button>
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setMenuOpenId(menuOpen ? null : p.id)}
                          className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#2C2C2C] hover:text-[#F5F5F5]"
                          aria-label={`${p.display_name} options`}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                        {menuOpen && (
                          <div className="absolute right-0 bottom-9 z-30 w-44 rounded-xl border border-[#3A3A3A] bg-[#2C2C2C] p-1 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setDiagnosticsOpenId(diagOpen ? null : p.id);
                                setMenuOpenId(null);
                              }}
                              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-[#F5F5F5] hover:bg-[#383838]"
                            >
                              {diagOpen ? "Hide diagnostics" : "View diagnostics"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (p.is_enabled && p.status === "connected") {
                                  setConfirmDisable(p);
                                  setMenuOpenId(null);
                                } else {
                                  handleToggleProvider(p);
                                }
                              }}
                              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-[#A1A1AA] hover:bg-[#383838] hover:text-[#F5F5F5]"
                            >
                              {p.is_enabled ? "Disable provider" : "Enable provider"}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. Dedicated Ollama Local Model Management Section */}
        {ollamaProvider && (
          <section className="rounded-2xl border border-[#333333] bg-[#262626] p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-[#F5F5F5]">Ollama Local Runtime</h2>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                        getStatusBadge(
                          getProviderUIState(
                            ollamaProvider,
                            testingId === ollamaProvider.id || testingId === "all"
                          )
                        ).badgeClass
                      }`}
                    >
                      {
                        getStatusBadge(
                          getProviderUIState(
                            ollamaProvider,
                            testingId === ollamaProvider.id || testingId === "all"
                          )
                        ).label
                      }
                    </span>
                  </div>
                  <p className="text-xs text-[#A1A1AA]">
                    Local Tier models execute privately on your hardware with zero per-token cloud cost.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openConfigureModal(ollamaProvider)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2C2C2C] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#353535]"
                >
                  <Wrench className="h-3 w-3" />
                  <span>Configure Endpoint</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTestProvider(ollamaProvider)}
                  disabled={testingId === ollamaProvider.id}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#3A3A3A] px-3 text-xs text-[#F5F5F5] hover:bg-[#2C2C2C]"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${testingId === ollamaProvider.id ? "animate-spin" : ""}`}
                  />
                  <span>Refresh Installed Models</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] p-3">
                <div className="text-[11px] text-[#71717A]">Configured Endpoint</div>
                <div className="mt-1 truncate font-mono text-[#F5F5F5]">{ollamaProvider.base_url}</div>
              </div>
              <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] p-3">
                <div className="text-[11px] text-[#71717A]">Installed &amp; Reachable Models</div>
                <div className="mt-1 font-medium text-[#F5F5F5]">
                  {ollamaInstalledModels.length}{" "}
                  <span className="text-[#71717A]">
                    / {localModels.length} local catalog entries
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] p-3">
                <div className="text-[11px] text-[#71717A]">Last Connection Check</div>
                <div className="mt-1 text-[#F5F5F5]">
                  {ollamaProvider.last_checked_at
                    ? new Date(ollamaProvider.last_checked_at).toLocaleString()
                    : "Not checked yet"}
                </div>
              </div>
            </div>

            {ollamaInstalledModels.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {ollamaInstalledModels.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 font-mono text-[11px] text-cyan-200"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {m.model_identifier}
                  </span>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2.5 text-xs text-[#A1A1AA]">
                No running Ollama models detected at{" "}
                <code className="text-[#F5F5F5]">{ollamaProvider.base_url}</code>. If ROUTEX runs inside Docker while Ollama runs on the host, configure the endpoint as{" "}
                <code className="text-cyan-300">http://host.docker.internal:11434</code>.
              </div>
            )}
          </section>
        )}

        {/* 5. Model Capability & Pricing Registry */}
        <section ref={registryRef} className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F5]">Model Registry</h2>
              <p className="text-xs text-[#A1A1AA]">
                Manage model capabilities, pricing, availability, and routing tiers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAddingModel(true)}
              className="inline-flex h-8 items-center gap-1.5 self-start rounded-xl border border-[#3A3A3A] bg-[#262626] px-3 text-xs font-medium text-[#F5F5F5] hover:bg-[#2C2C2C]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Model</span>
            </button>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#71717A]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search models or identifiers..."
                className="h-9 w-full rounded-xl border border-[#353535] bg-[#262626] pl-9 pr-3 text-xs text-[#F5F5F5] placeholder:text-[#71717A] focus:border-violet-500 focus:outline-none"
              />
            </div>

            <select
              value={filterProvider}
              onChange={(e) => {
                setFilterProvider(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by provider"
              className="h-9 rounded-xl border border-[#353535] bg-[#262626] px-3 text-xs text-[#F5F5F5] focus:outline-none"
            >
              <option value="all">All Providers</option>
              {providers.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.display_name}
                </option>
              ))}
            </select>

            <select
              value={filterTier}
              onChange={(e) => {
                setFilterTier(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by tier"
              className="h-9 rounded-xl border border-[#353535] bg-[#262626] px-3 text-xs text-[#F5F5F5] focus:outline-none"
            >
              <option value="all">All Tiers</option>
              <option value="local">Local</option>
              <option value="balanced">Balanced</option>
              <option value="premium">Premium</option>
            </select>

            <select
              value={filterAvailability}
              onChange={(e) => {
                setFilterAvailability(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by availability"
              className="h-9 rounded-xl border border-[#353535] bg-[#262626] px-3 text-xs text-[#F5F5F5] focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="available">Available Only</option>
              <option value="unavailable">Unavailable</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "tier" | "price_asc" | "price_desc")}
              aria-label="Sort models"
              className="h-9 rounded-xl border border-[#353535] bg-[#262626] px-3 text-xs text-[#F5F5F5] focus:outline-none"
            >
              <option value="tier">Sort: Tier</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>

          {modelsError ? (
            <div className="flex items-center justify-between rounded-2xl border border-rose-500/30 bg-[#262626] p-4 text-xs text-rose-200">
              <span>Failed to load model registry.</span>
              <button
                type="button"
                onClick={() => refetchModels()}
                className="rounded-lg bg-white/10 px-3 py-1.5 hover:bg-white/20"
              >
                Retry
              </button>
            </div>
          ) : loadingModels ? (
            <div className="h-64 animate-pulse rounded-2xl border border-[#323232] bg-[#262626]" />
          ) : paginatedModels.length === 0 ? (
            <div className="rounded-2xl border border-[#333333] bg-[#262626] p-10 text-center space-y-2">
              <Boxes className="mx-auto h-6 w-6 text-[#71717A]" />
              <div className="text-sm font-medium text-[#F5F5F5]">No matching models</div>
              <p className="text-xs text-[#A1A1AA]">
                Adjust your search or filters, or register a new model.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-[#333333] bg-[#262626]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#333333] bg-[#1E1E1E] text-[#A1A1AA]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Model</th>
                      <th className="px-4 py-3 font-medium">Provider</th>
                      <th className="px-4 py-3 font-medium">Tier</th>
                      <th className="px-4 py-3 font-medium">Capabilities</th>
                      <th className="px-4 py-3 font-medium">Context</th>
                      <th className="px-4 py-3 font-medium">Pricing (per 1M)</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303030]">
                    {paginatedModels.map((m) => {
                      const showAllCaps = expandedCapsId === m.id;
                      const visibleCaps = showAllCaps ? m.capabilities : m.capabilities.slice(0, 3);
                      const hiddenCount = Math.max(0, m.capabilities.length - 3);
                      const isLive = m.is_available && m.is_enabled;

                      return (
                        <tr key={m.id} className="hover:bg-[#2C2C2C]/60 transition">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <Cpu className="h-4 w-4 shrink-0 text-[#71717A]" />
                              <div>
                                <div className="font-medium text-[#F5F5F5]">{m.display_name}</div>
                                <div className="font-mono text-[11px] text-[#71717A]">
                                  {m.model_identifier}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-[#A1A1AA]">{m.provider_display_name}</td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-medium uppercase ${
                                m.tier === "local"
                                  ? "bg-cyan-500/15 text-cyan-300"
                                  : m.tier === "balanced"
                                    ? "bg-violet-500/15 text-violet-300"
                                    : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {m.tier}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap items-center gap-1 max-w-[210px]">
                              {visibleCaps.map((cap) => (
                                <span
                                  key={cap}
                                  className="rounded bg-[#1B1B1B] px-1.5 py-0.5 text-[10px] text-[#A1A1AA]"
                                >
                                  {CAPABILITY_LABELS[cap] || cap}
                                </span>
                              ))}
                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedCapsId(showAllCaps ? null : m.id)}
                                  title={m.capabilities.slice(3).join(", ")}
                                  className="rounded bg-[#323232] px-1.5 py-0.5 text-[10px] text-[#F5F5F5] hover:bg-[#3C3C3C]"
                                >
                                  {showAllCaps ? "Less" : `+${hiddenCount}`}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-[#A1A1AA]">
                            {(m.context_window / 1000).toFixed(0)}k
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[#F5F5F5]">
                            {m.input_price_per_1m === 0 && m.output_price_per_1m === 0 ? (
                              <span className="text-cyan-300">Free (Local)</span>
                            ) : (
                              <span>
                                ${m.input_price_per_1m.toFixed(2)} / ${m.output_price_per_1m.toFixed(2)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            {isLive ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                Available
                              </span>
                            ) : !m.is_enabled ? (
                              <span className="text-[#71717A]">Disabled</span>
                            ) : (
                              <span className="text-[#A1A1AA]">Unavailable</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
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
                                className="rounded-lg border border-[#383838] px-2.5 py-1 text-[11px] text-[#F5F5F5] hover:bg-[#323232]"
                              >
                                Configure
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleModel(m)}
                                className="rounded-lg px-2 py-1 text-[11px] text-[#A1A1AA] hover:bg-[#323232] hover:text-[#F5F5F5]"
                              >
                                {m.is_enabled ? "Disable" : "Enable"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {paginatedModels.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-[#333333] bg-[#262626] p-4 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#F5F5F5]">{m.display_name}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          {m.provider_display_name} · {m.model_identifier}
                        </div>
                      </div>
                      <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] uppercase text-violet-300">
                        {m.tier}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {m.capabilities.slice(0, 4).map((cap) => (
                        <span key={cap} className="rounded bg-[#1B1B1B] px-1.5 py-0.5 text-[10px] text-[#A1A1AA]">
                          {CAPABILITY_LABELS[cap] || cap}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <span>
                        ${m.input_price_per_1m.toFixed(2)} / ${m.output_price_per_1m.toFixed(2)} per 1M
                      </span>
                      <span>{(m.context_window / 1000).toFixed(0)}k ctx</span>
                    </div>
                    <div className="flex justify-end gap-2 border-t border-[#303030] pt-2.5">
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
                        className="rounded-lg border border-[#383838] px-3 py-1 text-xs"
                      >
                        Configure
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleModel(m)}
                        className="rounded-lg px-3 py-1 text-xs text-[#A1A1AA]"
                      >
                        {m.is_enabled ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-xs text-[#A1A1AA]">
                  <span>
                    Showing {(currentPage - 1) * pageSize + 1}–
                    {Math.min(currentPage * pageSize, filteredModels.length)} of {filteredModels.length} models
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#353535] bg-[#262626] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-2">
                      Page {currentPage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#353535] bg-[#262626] disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* MODAL: Configure Provider */}
        {configuringProvider && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form
              onSubmit={(e) => handleSaveProviderConfig(e, false)}
              className="w-full max-w-md rounded-2xl border border-[#3A3A3A] bg-[#262626] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F5F5F5]">
                  Configure {configuringProvider.display_name}
                </h3>
                <button
                  type="button"
                  onClick={() => setConfiguringProvider(null)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#333333] hover:text-white"
                  aria-label="Close modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-[#A1A1AA]">
                {PROVIDER_META[configuringProvider.provider_type]?.docsHint ||
                  "Configure provider endpoint and credentials."}
              </p>

              {configuringProvider.api_key_env_var && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-[#A1A1AA]">API Key</label>
                    {configuringProvider.api_key_configured && (
                      <span className="text-[11px] text-emerald-400">Stored on server</span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showApiKey ? "text" : "password"}
                      value={provApiKey}
                      onChange={(e) => setProvApiKey(e.target.value)}
                      placeholder={
                        configuringProvider.api_key_configured
                          ? "•••••••••••••••• (leave blank to keep existing)"
                          : "Enter API key"
                      }
                      className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] py-2 pl-3 pr-9 text-xs text-[#F5F5F5] focus:border-violet-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="absolute right-2.5 top-2 text-[#71717A] hover:text-[#F5F5F5]"
                      aria-label={showApiKey ? "Hide API key" : "Show API key"}
                    >
                      {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    Keys are sent over POST to the backend and are never stored in browser storage.
                  </p>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                  Endpoint Base URL
                </label>
                <input
                  type="url"
                  required
                  value={provBaseUrl}
                  onChange={(e) => setProvBaseUrl(e.target.value)}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 font-mono text-xs text-[#F5F5F5] focus:border-violet-500 focus:outline-none"
                />
                {configuringProvider.provider_type === "ollama" && (
                  <p className="mt-1.5 text-[11px] text-[#71717A]">
                    Running locally? Use <code>http://localhost:11434</code>. Running ROUTEX inside Docker? Use{" "}
                    <code className="text-cyan-300">http://host.docker.internal:11434</code>.
                  </p>
                )}
              </div>

              {provFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                    provFeedback.type === "success"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  {provFeedback.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <span>{provFeedback.text}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfiguringProvider(null)}
                  className="rounded-xl px-3 py-2 text-xs text-[#A1A1AA] hover:bg-[#323232]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={provSaving}
                  onClick={(e) => handleSaveProviderConfig(e, true)}
                  className="rounded-xl border border-[#3A3A3A] bg-[#2C2C2C] px-3.5 py-2 text-xs font-medium text-[#F5F5F5] hover:bg-[#353535] disabled:opacity-50"
                >
                  Test Connection
                </button>
                <button
                  type="submit"
                  disabled={provSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F5F5] px-4 py-2 text-xs font-medium text-[#171717] hover:bg-white disabled:opacity-50"
                >
                  {provSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Configuration</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MODAL: Add Provider */}
        {addingProvider && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleCreateProvider}
              className="w-full max-w-md rounded-2xl border border-[#3A3A3A] bg-[#262626] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F5F5F5]">Add Provider</h3>
                <button
                  type="button"
                  onClick={() => setAddingProvider(false)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#333333]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  pattern="^[a-z0-9_-]+$"
                  placeholder="Slug name (e.g. groq-prod)"
                  value={newProvider.name}
                  onChange={(e) => setNewProvider({ ...newProvider, name: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                />
                <input
                  type="text"
                  required
                  placeholder="Display name (e.g. Groq Cloud)"
                  value={newProvider.display_name}
                  onChange={(e) => setNewProvider({ ...newProvider, display_name: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                />
                <select
                  value={newProvider.provider_type}
                  onChange={(e) => setNewProvider({ ...newProvider, provider_type: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                >
                  <option value="openai">OpenAI-Compatible</option>
                  <option value="ollama">Ollama</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="openrouter">OpenRouter</option>
                </select>
                <input
                  type="url"
                  required
                  placeholder="Base URL"
                  value={newProvider.base_url}
                  onChange={(e) => setNewProvider({ ...newProvider, base_url: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 font-mono text-xs text-[#F5F5F5]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingProvider(false)}
                  className="rounded-xl px-3 py-2 text-xs text-[#A1A1AA] hover:bg-[#323232]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#F5F5F5] px-4 py-2 text-xs font-medium text-[#171717]"
                >
                  Create Provider
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MODAL: Register Model */}
        {addingModel && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleAddModel}
              className="w-full max-w-md rounded-2xl border border-[#3A3A3A] bg-[#262626] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F5F5F5]">Register Model</h3>
                <button
                  type="button"
                  onClick={() => setAddingModel(false)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#333333]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3">
                <select
                  value={newModel.provider_id || providers[0]?.id || ""}
                  onChange={(e) => setNewModel({ ...newModel, provider_id: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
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
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 font-mono text-xs text-[#F5F5F5]"
                />
                <input
                  type="text"
                  required
                  placeholder="Display name"
                  value={newModel.display_name}
                  onChange={(e) => setNewModel({ ...newModel, display_name: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                />
                <select
                  value={newModel.tier}
                  onChange={(e) => setNewModel({ ...newModel, tier: e.target.value })}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                >
                  <option value="local">Local Tier</option>
                  <option value="balanced">Balanced Tier</option>
                  <option value="premium">Premium Tier</option>
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Input $/1M"
                    value={newModel.input_price_per_1m}
                    onChange={(e) => setNewModel({ ...newModel, input_price_per_1m: e.target.value })}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Output $/1M"
                    value={newModel.output_price_per_1m}
                    onChange={(e) => setNewModel({ ...newModel, output_price_per_1m: e.target.value })}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingModel(false)}
                  className="rounded-xl px-3 py-2 text-xs text-[#A1A1AA] hover:bg-[#323232]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#F5F5F5] px-4 py-2 text-xs font-medium text-[#171717]"
                >
                  Save Model
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MODAL: Configure Model */}
        {editingModel && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form
              onSubmit={handleSaveModelConfig}
              className="w-full max-w-md rounded-2xl border border-[#3A3A3A] bg-[#262626] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F5F5F5]">
                  Configure {editingModel.display_name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingModel(null)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#333333]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Tier</label>
                  <select
                    value={editTier}
                    onChange={(e) => setEditTier(e.target.value as "local" | "balanced" | "premium")}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  >
                    <option value="local">Local</option>
                    <option value="balanced">Balanced</option>
                    <option value="premium">Premium</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Quality Prior (0–1)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={editQualityPrior}
                    onChange={(e) => setEditQualityPrior(e.target.value)}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#A1A1AA]">Context Window (tokens)</label>
                <input
                  type="number"
                  min="512"
                  value={editContextWindow}
                  onChange={(e) => setEditContextWindow(e.target.value)}
                  className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Input Price ($/1M)</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={inPrice}
                    onChange={(e) => setInPrice(e.target.value)}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Output Price ($/1M)</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={outPrice}
                    onChange={(e) => setOutPrice(e.target.value)}
                    className="w-full rounded-xl border border-[#3A3A3A] bg-[#1E1E1E] px-3 py-2 text-xs text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingModel(null)}
                  className="rounded-xl px-3 py-2 text-xs text-[#A1A1AA] hover:bg-[#323232]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#F5F5F5] px-4 py-2 text-xs font-medium text-[#171717]"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MODAL: Confirm Disable Provider */}
        {confirmDisable && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[#3A3A3A] bg-[#262626] p-6 shadow-2xl space-y-4">
              <h3 className="text-sm font-semibold text-[#F5F5F5]">
                Disable {confirmDisable.display_name}?
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Models from this provider will be excluded from automatic routing until re-enabled.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDisable(null)}
                  className="rounded-xl px-3 py-1.5 text-xs text-[#A1A1AA] hover:bg-[#323232]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleProvider(confirmDisable)}
                  className="rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-600"
                >
                  Disable Provider
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
};
