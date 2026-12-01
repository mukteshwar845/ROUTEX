from dataclasses import dataclass, field
from typing import Any


@dataclass
class AnalysisResult:
    task_category: str
    complexity_score: int  # 0-100
    reasoning_depth: str  # shallow | moderate | deep
    context_tokens_est: int
    expected_output_tokens_est: int
    required_capabilities: list[str]
    signals: dict[str, Any] = field(default_factory=dict)
    classification_method: str = "multi_signal_heuristic"


@dataclass
class SubTaskSpec:
    index: int
    title: str
    prompt: str
    task_category: str
    complexity_score: int
    required_capabilities: list[str]
    depends_on: list[int] = field(default_factory=list)
    recommended_tier: str = "balanced"


@dataclass
class ModelCandidate:
    model_id: str
    provider_id: str
    provider_name: str
    provider_type: str
    model_identifier: str
    display_name: str
    tier: str
    capabilities: list[str]
    context_window: int
    input_price_per_1m: float
    output_price_per_1m: float
    quality_score_prior: float
    avg_latency_ms: float | None
    estimated_cost_usd: float


@dataclass
class EvaluationCheck:
    name: str
    passed: bool
    detail: str


@dataclass
class EvaluationResult:
    passed: bool
    score: float  # 0.0 - 1.0
    confidence: float  # 0.0 - 1.0
    evaluation_method: str
    checks: list[EvaluationCheck] = field(default_factory=list)
    notes: str | None = None

