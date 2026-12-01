from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.entities import CostRecord, LLMModel, ModelProvider, RoutingRule
from app.routing.types import AnalysisResult, ModelCandidate

TIER_ORDER = ["local", "balanced", "premium"]


def calculate_cost_usd(
    input_tokens: int,
    output_tokens: int,
    input_price_per_1m: float,
    output_price_per_1m: float,
) -> float:
    in_cost = (max(0, input_tokens) / 1_000_000.0) * max(0.0, input_price_per_1m)
    out_cost = (max(0, output_tokens) / 1_000_000.0) * max(0.0, output_price_per_1m)
    return round(in_cost + out_cost, 8)


async def get_active_routing_rule(db: AsyncSession, workspace_id: str) -> RoutingRule | None:
    res = await db.execute(
        select(RoutingRule)
        .where(RoutingRule.workspace_id == workspace_id, RoutingRule.is_enabled.is_(True))
        .order_by(RoutingRule.priority.asc(), RoutingRule.created_at.asc())
    )
    return res.scalars().first()


async def get_workspace_spend(db: AsyncSession, workspace_id: str, days: int = 30) -> float:
    from datetime import datetime, timedelta, timezone

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    res = await db.execute(
        select(func.coalesce(func.sum(CostRecord.actual_cost_usd), 0.0)).where(
            CostRecord.workspace_id == workspace_id,
            CostRecord.recorded_at >= cutoff,
        )
    )
    return float(res.scalar_one() or 0.0)


async def load_available_models(
    db: AsyncSession,
    analysis: AnalysisResult,
    include_unavailable: bool = False,
) -> list[ModelCandidate]:
    stmt = (
        select(LLMModel, ModelProvider)
        .join(ModelProvider, LLMModel.provider_id == ModelProvider.id)
        .where(LLMModel.is_enabled.is_(True), ModelProvider.is_enabled.is_(True))
    )
    if not include_unavailable:
        stmt = stmt.where(LLMModel.is_available.is_(True), ModelProvider.status == "connected")

    res = await db.execute(stmt)
    rows = res.all()
    candidates: list[ModelCandidate] = []
    req_caps = set(analysis.required_capabilities)

    for model, provider in rows:
        caps = set(model.capabilities_json or [])
        # Context window check
        if model.context_window < analysis.context_tokens_est + analysis.expected_output_tokens_est:
            continue
        # Vision is strictly required if images are attached
        if "vision" in req_caps and "vision" not in caps:
            continue

        est_cost = calculate_cost_usd(
            analysis.context_tokens_est,
            analysis.expected_output_tokens_est,
            model.input_price_per_1m,
            model.output_price_per_1m,
        )
        candidates.append(
            ModelCandidate(
                model_id=model.id,
                provider_id=provider.id,
                provider_name=provider.name,
                provider_type=provider.provider_type,
                model_identifier=model.model_identifier,
                display_name=model.display_name,
                tier=model.tier,
                capabilities=list(caps),
                context_window=model.context_window,
                input_price_per_1m=model.input_price_per_1m,
                output_price_per_1m=model.output_price_per_1m,
                quality_score_prior=model.quality_score_prior,
                avg_latency_ms=model.avg_latency_ms,
                estimated_cost_usd=est_cost,
            )
        )

    return candidates


def select_baseline_model(candidates: list[ModelCandidate]) -> ModelCandidate | None:
    if not candidates:
        return None
    premium = [c for c in candidates if c.tier == "premium"]
    pool = premium or candidates
    return max(pool, key=lambda c: (c.quality_score_prior, c.output_price_per_1m))


def select_candidate_model(
    candidates: list[ModelCandidate],
    analysis: AnalysisResult,
    preference: str = "auto",
    rule: RoutingRule | None = None,
    min_tier: str | None = None,
    excluded_model_ids: set[str] | None = None,
    budget_exceeded: bool = False,
) -> tuple[ModelCandidate | None, str, str]:
    """
    Returns (selected_candidate, target_tier, routing_reason).
    Selects the least expensive suitable model that satisfies tier, capabilities, and quality requirements.
    """
    excluded = excluded_model_ids or set()
    pool = [c for c in candidates if c.model_id not in excluded]
    if not pool:
        return None, "unavailable", "No enabled & connected models satisfy context/capability requirements."

    local_max = rule.local_max_complexity if rule else settings.DEFAULT_LOCAL_MAX_COMPLEXITY
    balanced_max = rule.balanced_max_complexity if rule else settings.DEFAULT_BALANCED_MAX_COMPLEXITY
    min_quality = rule.min_quality_score if rule else 0.65

    # Determine target tier
    if preference in ("local", "balanced", "premium"):
        target_tier = preference
        reason_prefix = f"Manual preference '{preference}'"
    elif rule and rule.force_tier in TIER_ORDER:
        target_tier = rule.force_tier
        reason_prefix = f"Workspace rule '{rule.name}' forced tier '{target_tier}'"
    elif rule and analysis.task_category in (rule.task_overrides_json or {}):
        target_tier = rule.task_overrides_json[analysis.task_category]
        reason_prefix = f"Task override for '{analysis.task_category}' mapped to '{target_tier}'"
    else:
        if analysis.complexity_score <= local_max:
            target_tier = "local"
        elif analysis.complexity_score <= balanced_max:
            target_tier = "balanced"
        else:
            target_tier = "premium"
        reason_prefix = (
            f"Complexity {analysis.complexity_score}/100 ({analysis.task_category}, "
            f"depth={analysis.reasoning_depth}) mapped to '{target_tier}' tier"
        )

    if budget_exceeded and target_tier == "premium" and preference == "auto":
        target_tier = "balanced"
        reason_prefix += "; downgraded to 'balanced' due to workspace budget cap"

    # Enforce escalation minimum tier if provided
    if min_tier in TIER_ORDER:
        if TIER_ORDER.index(target_tier) < TIER_ORDER.index(min_tier):
            target_tier = min_tier
            reason_prefix += f"; escalated minimum tier to '{min_tier}'"

    # Model override from workspace rule
    if preference == "auto" and rule and analysis.task_category in (rule.model_overrides_json or {}):
        override_id = rule.model_overrides_json[analysis.task_category]
        for c in pool:
            if c.model_id == override_id or c.model_identifier == override_id:
                return c, c.tier, f"{reason_prefix}; matched rule model override '{c.display_name}'."

    req_caps = set(analysis.required_capabilities)

    def _cap_score(c: ModelCandidate) -> tuple[int, float, float, float]:
        # Higher capability match count, lower cost, higher quality prior
        matched_caps = len(req_caps.intersection(set(c.capabilities)))
        missing_caps = len(req_caps - set(c.capabilities))
        return (
            missing_caps,
            c.estimated_cost_usd,
            -c.quality_score_prior,
            -matched_caps,
        )

    # First check target tier; if none available in Auto mode, step gracefully to nearest available tier
    tier_candidates = [c for c in pool if c.tier == target_tier]
    if preference in ("local", "balanced", "premium") and not tier_candidates:
        return (
            None,
            target_tier,
            f"Manual tier '{target_tier}' has no connected/available models matching your request.",
        )

    # In Auto mode, ensure selected model satisfies required capabilities if any model in pool does
    if preference == "auto" and req_caps:
        capable_in_tier = [c for c in tier_candidates if req_caps.issubset(set(c.capabilities))]
        if capable_in_tier:
            tier_candidates = capable_in_tier
        else:
            idx = TIER_ORDER.index(target_tier)
            for higher_tier in TIER_ORDER[idx + 1 :]:
                capable_higher = [
                    c for c in pool if c.tier == higher_tier and req_caps.issubset(set(c.capabilities))
                ]
                if capable_higher:
                    reason_prefix += (
                        f"; '{target_tier}' lacked required capabilities {sorted(req_caps)}, "
                        f"upgraded to '{higher_tier}'"
                    )
                    target_tier = higher_tier
                    tier_candidates = capable_higher
                    break

    if not tier_candidates:
        # Auto fallback search order from target tier upwards, then downwards
        idx = TIER_ORDER.index(target_tier)
        fallback_order = TIER_ORDER[idx:] + list(reversed(TIER_ORDER[:idx]))
        for fallback_tier in fallback_order:
            tier_candidates = [c for c in pool if c.tier == fallback_tier]
            if tier_candidates:
                reason_prefix += f"; '{target_tier}' unavailable, fell back to '{fallback_tier}'"
                target_tier = fallback_tier
                break

    # Filter by minimum quality prior when possible
    qualified = [c for c in tier_candidates if c.quality_score_prior >= min_quality]
    if not qualified:
        qualified = tier_candidates

    # Sort to pick least expensive model meeting capabilities & quality
    qualified.sort(key=_cap_score)
    chosen = qualified[0]
    return (
        chosen,
        chosen.tier,
        f"{reason_prefix}; selected '{chosen.display_name}' (est. ${chosen.estimated_cost_usd:.6f}).",
    )
