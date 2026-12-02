export type ModelPreference = "auto" | "local" | "balanced" | "premium";

export interface User {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  is_admin: boolean;
  created_at: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  created_at: string;
}

export interface UserPreferences {
  theme: "dark" | "light";
  default_model_preference: ModelPreference;
  default_workspace_id: string | null;
  show_routing_metadata: boolean;
  stream_responses: boolean;
  privacy_opt_out_logs: boolean;
  custom_instructions: string | null;
}

export interface AttachmentMeta {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  is_image?: boolean;
  chunk_count?: number;
  processing_status?: string;
  text_preview?: string;
  created_at?: string;
}

export interface ExecutionMetadata {
  routing_decision_id?: string;
  original_prompt?: string;
  request_mode?: string;
  override_used?: boolean;
  model_id?: string;
  model_name?: string;
  model_identifier?: string;
  provider?: string;
  tier?: string;
  task_category?: string;
  complexity_score?: number;
  complexity_level?: "low" | "medium" | "high" | string;
  reasoning_depth?: string;
  routing_reason?: string;
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  cost_usd?: number;
  cost_basis?: "measured" | "estimated" | string;
  baseline_model?: string | null;
  baseline_estimated_cost_usd?: number;
  latency_ms?: number;
  escalated?: boolean;
  escalation_count?: number;
  escalation_reason?: string | null;
  escalation_history?: Array<{
    attempt: number;
    model_name: string;
    tier: string;
    status: string;
    tokens: number;
    cost_usd: number;
    latency_ms: number;
    quality_score: number;
    reason?: string | null;
  }>;
  alternative_models?: Array<{
    model_id: string;
    display_name: string;
    tier: string;
    provider_name: string;
    estimated_cost_usd: number;
  }>;
  was_split?: boolean;
  subtasks?: Array<{
    index: number;
    title: string;
    task_category?: string;
    complexity_score?: number;
    model_name?: string | null;
    tier?: string;
    status?: string;
    tokens?: number;
    latency_ms?: number;
    error?: string | null;
  }>;
  quality_score?: number | null;
  validation_status?: string;
  evaluation_method?: string | null;
  validation_checks?: Array<{
    name: string;
    passed: boolean;
    detail: string;
  }>;
  is_partial?: boolean;
}

export interface Message {
  id: string;
  conversation_id: string;
  parent_id: string | null;
  role: "user" | "assistant" | "system";
  content: string;
  attachments_json: AttachmentMeta[];
  execution_metadata_json: ExecutionMetadata | null;
  is_partial: boolean;
  error_message: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  workspace_id: string;
  user_id: string;
  title: string;
  is_archived: boolean;
  model_preference: string;
  share_token: string | null;
  created_at: string;
  updated_at: string;
  messages?: Message[];
}

export interface ModelProviderInfo {
  id: string;
  name: string;
  display_name: string;
  provider_type: string;
  base_url?: string;
  api_key_env_var?: string | null;
  api_key_configured: boolean;
  is_enabled: boolean;
  status: string;
  last_checked_at: string | null;
  last_error: string | null;
}

export interface ModelInfo {
  id: string;
  provider_id: string;
  provider_name: string;
  provider_display_name: string;
  provider_status: string;
  model_identifier: string;
  display_name: string;
  tier: "local" | "balanced" | "premium";
  capabilities: string[];
  context_window: number;
  input_price_per_1m: number;
  output_price_per_1m: number;
  pricing_source: string;
  avg_latency_ms: number | null;
  quality_score_prior: number;
  is_available: boolean;
  is_enabled: boolean;
}

export interface RoutingDecisionRecord {
  id: string;
  conversation_id: string | null;
  message_id: string | null;
  request_mode: string;
  prompt_preview: string;
  task_category: string;
  complexity_score: number;
  reasoning_depth: string;
  context_tokens_est: number;
  expected_output_tokens_est: number;
  required_capabilities: string[];
  selected_model_name: string | null;
  selected_tier: string | null;
  baseline_model_name: string | null;
  was_split: boolean;
  subtasks: any[];
  escalated: boolean;
  escalation_count: number;
  escalation_reason: string | null;
  routing_reason: string;
  analysis_signals: Record<string, any>;
  total_latency_ms: number;
  status: string;
  created_at: string;
  executions: any[];
  evaluations: any[];
}

export interface RoutingRule {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  is_enabled: boolean;
  priority: number;
  local_max_complexity: number;
  balanced_max_complexity: number;
  monthly_budget_usd: number | null;
  daily_budget_usd: number | null;
  max_escalations: number;
  min_quality_score: number;
  enable_task_splitting: boolean;
  force_tier: string | null;
  task_overrides_json: Record<string, string>;
  model_overrides_json: Record<string, string>;
}

export interface AnalyticsOverview {
  window_days: number;
  total_requests: number;
  total_cost_usd: number;
  measured_cost_usd: number;
  estimated_cost_usd: number;
  always_premium_baseline_cost_usd: number;
  estimated_savings_usd: number;
  estimated_savings_pct: number;
  cost_per_request_usd: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_tokens: number;
  avg_latency_ms: number;
  escalation_count: number;
  split_count: number;
  tier_distribution: Array<{ tier: string; count: number }>;
  model_usage: Array<{
    model_identifier: string;
    tier: string;
    executions: number;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
  }>;
  daily_spending: Array<{
    date: string;
    actual_cost_usd: number;
    baseline_cost_usd: number;
    requests: number;
  }>;
}

export interface BenchmarkRun {
  id: string;
  name: string;
  status: string;
  baseline_model_id: string | null;
  prompt_set_json: Array<{ title: string; prompt: string; category: string }>;
  results_json: Array<Record<string, any>>;
  summary_json: Record<string, any>;
  created_at: string;
  completed_at: string | null;
}

