from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_user_workspace
from app.db.session import get_db
from app.models.entities import (
    BenchmarkRun,
    CostRecord,
    LLMModel,
    ModelProvider,
    RoutingDecision,
    TokenUsage,
    User,
)
from app.providers.base import ChatMessageInput
from app.providers.registry import provider_registry
from app.routing.analyzer import analyze_request
from app.routing.engine import router_engine
from app.routing.evaluator import evaluate_response_quality
from app.routing.policy import calculate_cost_usd
from app.schemas.api import BenchmarkCreateRequest

router = APIRouter(tags=["analytics_and_benchmarks"])


@router.get("/analytics/overview")
async def analytics_overview(
    workspace_id: str | None = None,
    days: int = Query(default=30, ge=1, le=365),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    dec_res = await db.execute(
        select(RoutingDecision).where(
            RoutingDecision.workspace_id == ws.id,
            RoutingDecision.created_at >= cutoff,
        )
    )
    decisions = dec_res.scalars().all()

    cost_res = await db.execute(
        select(CostRecord).where(
            CostRecord.workspace_id == ws.id,
            CostRecord.recorded_at >= cutoff,
        )
    )
    cost_rows = cost_res.scalars().all()

    tok_res = await db.execute(
        select(TokenUsage).where(
            TokenUsage.workspace_id == ws.id,
            TokenUsage.recorded_at >= cutoff,
        )
    )
    token_rows = tok_res.scalars().all()

    total_requests = len(decisions)
    total_cost = round(sum(c.actual_cost_usd for c in cost_rows), 6)
    baseline_cost = round(sum(c.baseline_estimated_cost_usd for c in cost_rows), 6)
    measured_cost = round(sum(c.actual_cost_usd for c in cost_rows if c.cost_basis == "measured"), 6)
    estimated_cost = round(sum(c.actual_cost_usd for c in cost_rows if c.cost_basis != "measured"), 6)
    estimated_savings = round(max(0.0, baseline_cost - total_cost), 6)
    savings_pct = round((estimated_savings / baseline_cost) * 100.0, 2) if baseline_cost > 0 else 0.0
    cost_per_request = round(total_cost / total_requests, 6) if total_requests > 0 else 0.0

    total_input_tokens = sum(t.input_tokens for t in token_rows)
    total_output_tokens = sum(t.output_tokens for t in token_rows)
    total_tokens = sum(t.total_tokens for t in token_rows)

    avg_latency_ms = (
        round(sum(d.total_latency_ms for d in decisions) / total_requests, 2)
        if total_requests > 0
        else 0.0
    )
    escalation_count = sum(1 for d in decisions if d.escalated)
    split_count = sum(1 for d in decisions if d.was_split)

    tier_counts: dict[str, int] = {"local": 0, "balanced": 0, "premium": 0}
    for d in decisions:
        t = d.selected_tier or "unknown"
        tier_counts[t] = tier_counts.get(t, 0) + 1

    model_usage_map: dict[str, dict] = {}
    for t in token_rows:
        entry = model_usage_map.setdefault(
            t.model_identifier,
            {
                "model_identifier": t.model_identifier,
                "tier": t.tier,
                "executions": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
            },
        )
        entry["executions"] += 1
        entry["input_tokens"] += t.input_tokens
        entry["output_tokens"] += t.output_tokens
        entry["total_tokens"] += t.total_tokens

    # Daily spending series
    daily_map: dict[str, dict] = {}
    for c in cost_rows:
        day = c.recorded_at.date().isoformat()
        d_entry = daily_map.setdefault(
            day,
            {"date": day, "actual_cost_usd": 0.0, "baseline_cost_usd": 0.0, "requests": 0},
        )
        d_entry["actual_cost_usd"] = round(d_entry["actual_cost_usd"] + c.actual_cost_usd, 6)
        d_entry["baseline_cost_usd"] = round(
            d_entry["baseline_cost_usd"] + c.baseline_estimated_cost_usd, 6
        )

    for d in decisions:
        day = d.created_at.date().isoformat()
        d_entry = daily_map.setdefault(
            day,
            {"date": day, "actual_cost_usd": 0.0, "baseline_cost_usd": 0.0, "requests": 0},
        )
        d_entry["requests"] += 1

    daily_series = sorted(daily_map.values(), key=lambda item: item["date"])

    return {
        "window_days": days,
        "total_requests": total_requests,
        "total_cost_usd": total_cost,
        "measured_cost_usd": measured_cost,
        "estimated_cost_usd": estimated_cost,
        "always_premium_baseline_cost_usd": baseline_cost,
        "estimated_savings_usd": estimated_savings,
        "estimated_savings_pct": savings_pct,
        "cost_per_request_usd": cost_per_request,
        "total_input_tokens": total_input_tokens,
        "total_output_tokens": total_output_tokens,
        "total_tokens": total_tokens,
        "avg_latency_ms": avg_latency_ms,
        "escalation_count": escalation_count,
        "split_count": split_count,
        "tier_distribution": [
            {"tier": k, "count": v} for k, v in tier_counts.items() if v > 0 or k in ("local", "balanced", "premium")
        ],
        "model_usage": sorted(model_usage_map.values(), key=lambda m: m["total_tokens"], reverse=True),
        "daily_spending": daily_series,
    }


@router.get("/benchmarks")
async def list_benchmarks(
    workspace_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    res = await db.execute(
        select(BenchmarkRun)
        .where(BenchmarkRun.workspace_id == ws.id)
        .order_by(BenchmarkRun.created_at.desc())
        .limit(30)
    )
    return res.scalars().all()


@router.post("/benchmarks/run", status_code=status.HTTP_201_CREATED)
async def run_benchmark(
    payload: BenchmarkCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(payload.workspace_id, current_user, db)

    # Check if at least one provider is connected
    avail_res = await db.execute(
        select(LLMModel, ModelProvider)
        .join(ModelProvider, LLMModel.provider_id == ModelProvider.id)
        .where(
            LLMModel.is_enabled.is_(True),
            LLMModel.is_available.is_(True),
            ModelProvider.status == "connected",
        )
    )
    available_rows = avail_res.all()
    if not available_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot run live benchmarks without at least one connected model provider.",
        )

    baseline_row = None
    if payload.baseline_model_id:
        for m, p in available_rows:
            if m.id == payload.baseline_model_id:
                baseline_row = (m, p)
                break
    if not baseline_row:
        # Pick highest-tier/highest-prior available model as baseline
        baseline_row = max(
            available_rows,
            key=lambda pair: (
                {"local": 1, "balanced": 2, "premium": 3}.get(pair[0].tier, 0),
                pair[0].quality_score_prior,
            ),
        )

    base_model, base_provider = baseline_row
    base_adapter = provider_registry.get_adapter(base_provider)

    run = BenchmarkRun(
        workspace_id=ws.id,
        user_id=current_user.id,
        name=payload.name.strip(),
        status="running",
        baseline_model_id=base_model.id,
        prompt_set_json=[p.model_dump() for p in payload.prompts],
        results_json=[],
        summary_json={},
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    results = []
    routed_total_cost = 0.0
    baseline_total_cost = 0.0
    routed_latencies = []
    baseline_latencies = []
    routed_quality_scores = []
    baseline_quality_scores = []

    for item in payload.prompts:
        # 1. Execute through ROUTEX Auto intelligent routing
        routed_res = await router_engine.execute_non_streaming(
            db=db,
            workspace_id=ws.id,
            user_id=current_user.id,
            prompt=item.prompt,
            preference="auto",
        )
        analysis = analyze_request(item.prompt)
        routed_eval = evaluate_response_quality(item.prompt, routed_res.content, analysis)

        def _combine_with_expected(eval_obj, text_val: str) -> tuple[float, list[dict]]:
            checks_list = [
                {"name": c.name, "passed": c.passed, "detail": c.detail} for c in eval_obj.checks
            ]
            if not item.expected_substrings:
                return eval_obj.score, checks_list
            lower = (text_val or "").lower()
            matched = [s for s in item.expected_substrings if s.lower() in lower]
            exp_passed = len(matched) == len(item.expected_substrings)
            checks_list.append(
                {
                    "name": "expected_criteria_match",
                    "passed": exp_passed,
                    "detail": f"Matched {len(matched)}/{len(item.expected_substrings)} expected criteria",
                }
            )
            score_val = round(sum(1 for c in checks_list if c["passed"]) / max(1, len(checks_list)), 3)
            return score_val, checks_list

        routed_score, routed_checks = _combine_with_expected(routed_eval, routed_res.content)

        # 2. Execute baseline model directly for real side-by-side measurement
        try:
            base_resp = await base_adapter.chat_completion(
                model=base_model.model_identifier,
                messages=[ChatMessageInput(role="user", content=item.prompt)],
            )
            base_cost = calculate_cost_usd(
                base_resp.input_tokens,
                base_resp.output_tokens,
                base_model.input_price_per_1m,
                base_model.output_price_per_1m,
            )
            base_eval = evaluate_response_quality(item.prompt, base_resp.content, analysis)
            base_score, _ = _combine_with_expected(base_eval, base_resp.content)
            base_content = base_resp.content
            base_latency = base_resp.latency_ms
            base_tokens = base_resp.total_tokens
            base_err = None
        except Exception as exc:
            base_cost = 0.0
            base_eval = evaluate_response_quality(item.prompt, "", analysis)
            base_score = 0.0
            base_content = ""
            base_latency = 0.0
            base_tokens = 0
            base_err = str(exc)

        routed_total_cost += routed_res.total_cost_usd
        baseline_total_cost += base_cost
        routed_latencies.append(routed_res.total_latency_ms)
        baseline_latencies.append(base_latency)
        routed_quality_scores.append(routed_score)
        baseline_quality_scores.append(base_score)

        results.append(
            {
                "title": item.title,
                "category": item.category,
                "complexity_score": analysis.complexity_score,
                "routed_model": routed_res.selected_model_name,
                "routed_tier": routed_res.selected_tier,
                "routed_cost_usd": round(routed_res.total_cost_usd, 6),
                "routed_latency_ms": round(routed_res.total_latency_ms, 2),
                "routed_tokens": routed_res.total_tokens,
                "routed_quality_score": routed_score,
                "routed_escalated": routed_res.escalated,
                "routed_checks": routed_checks,
                "routed_response_preview": (routed_res.content or "")[:300],
                "baseline_model": base_model.display_name,
                "baseline_cost_usd": round(base_cost, 6),
                "baseline_latency_ms": round(base_latency, 2),
                "baseline_tokens": base_tokens,
                "baseline_quality_score": base_score,
                "baseline_response_preview": (base_content or "")[:300],
                "baseline_error": base_err,
            }
        )

    avg_routed_q = round(sum(routed_quality_scores) / max(1, len(routed_quality_scores)), 3)
    avg_base_q = round(sum(baseline_quality_scores) / max(1, len(baseline_quality_scores)), 3)
    cost_saved_usd = round(baseline_total_cost - routed_total_cost, 6)
    cost_savings_pct = (
        round((cost_saved_usd / baseline_total_cost) * 100.0, 2)
        if baseline_total_cost > 0
        else 0.0
    )

    run.results_json = results
    run.summary_json = {
        "prompt_count": len(results),
        "baseline_model": base_model.display_name,
        "routed_total_cost_usd": round(routed_total_cost, 6),
        "baseline_total_cost_usd": round(baseline_total_cost, 6),
        "cost_saved_usd": cost_saved_usd,
        "cost_savings_pct": cost_savings_pct,
        "avg_routed_latency_ms": round(sum(routed_latencies) / max(1, len(routed_latencies)), 2),
        "avg_baseline_latency_ms": round(sum(baseline_latencies) / max(1, len(baseline_latencies)), 2),
        "avg_routed_quality_score": avg_routed_q,
        "avg_baseline_quality_score": avg_base_q,
        "quality_gap": round(avg_routed_q - avg_base_q, 3),
        "evaluation_method": "task_specific_structural_and_criteria_validator",
    }
    run.status = "completed"
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(run)
    return run

