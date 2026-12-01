from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_user_workspace
from app.db.session import get_db
from app.models.entities import (
    ModelExecution,
    QualityEvaluation,
    RoutingDecision,
    RoutingRule,
    User,
)
from app.routing.engine import router_engine
from app.schemas.api import RoutingPreviewRequest, RoutingRuleCreate, RoutingRuleUpdate

router = APIRouter(tags=["router_and_rules"])


@router.post("/router/preview")
async def preview_routing(
    payload: RoutingPreviewRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(payload.workspace_id, current_user, db)
    return await router_engine.preview_route(
        db=db,
        workspace_id=ws.id,
        prompt=payload.prompt,
        preference=payload.model_preference,
    )


@router.get("/router/decisions")
async def list_routing_decisions(
    workspace_id: str | None = None,
    q: str | None = None,
    tier: str | None = None,
    escalated_only: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    stmt = select(RoutingDecision).where(
        RoutingDecision.workspace_id == ws.id,
        RoutingDecision.user_id == current_user.id,
    )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            RoutingDecision.prompt_preview.ilike(pattern)
            | RoutingDecision.task_category.ilike(pattern)
            | RoutingDecision.selected_model_name.ilike(pattern)
        )
    if tier:
        stmt = stmt.where(RoutingDecision.selected_tier == tier)
    if escalated_only:
        stmt = stmt.where(RoutingDecision.escalated.is_(True))

    stmt = stmt.order_by(RoutingDecision.created_at.desc()).offset(offset).limit(limit)
    res = await db.execute(stmt)
    decisions = res.scalars().all()

    decision_ids = [d.id for d in decisions]
    execs_by_dec: dict[str, list[dict]] = {}
    evals_by_dec: dict[str, list[dict]] = {}

    if decision_ids:
        ex_res = await db.execute(
            select(ModelExecution)
            .where(ModelExecution.routing_decision_id.in_(decision_ids))
            .order_by(ModelExecution.created_at.asc())
        )
        for ex in ex_res.scalars().all():
            execs_by_dec.setdefault(ex.routing_decision_id, []).append(
                {
                    "id": ex.id,
                    "subtask_index": ex.subtask_index,
                    "model_identifier": ex.model_identifier,
                    "provider_name": ex.provider_name,
                    "tier": ex.tier,
                    "attempt_number": ex.attempt_number,
                    "status": ex.status,
                    "input_tokens": ex.input_tokens,
                    "output_tokens": ex.output_tokens,
                    "total_tokens": ex.total_tokens,
                    "cost_usd": ex.cost_usd,
                    "cost_basis": ex.cost_basis,
                    "latency_ms": ex.latency_ms,
                    "error_message": ex.error_message,
                }
            )

        ev_res = await db.execute(
            select(QualityEvaluation).where(QualityEvaluation.routing_decision_id.in_(decision_ids))
        )
        for ev in ev_res.scalars().all():
            evals_by_dec.setdefault(ev.routing_decision_id, []).append(
                {
                    "id": ev.id,
                    "execution_id": ev.execution_id,
                    "evaluation_method": ev.evaluation_method,
                    "passed": ev.passed,
                    "confidence": ev.confidence,
                    "score": ev.score,
                    "checks": ev.checks_json,
                    "notes": ev.notes,
                }
            )

    return [
        {
            "id": d.id,
            "conversation_id": d.conversation_id,
            "message_id": d.message_id,
            "request_mode": d.request_mode,
            "prompt_preview": d.prompt_preview,
            "task_category": d.task_category,
            "complexity_score": d.complexity_score,
            "reasoning_depth": d.reasoning_depth,
            "context_tokens_est": d.context_tokens_est,
            "expected_output_tokens_est": d.expected_output_tokens_est,
            "required_capabilities": d.required_capabilities_json,
            "selected_model_name": d.selected_model_name,
            "selected_tier": d.selected_tier,
            "baseline_model_name": d.baseline_model_name,
            "was_split": d.was_split,
            "subtasks": d.subtasks_json,
            "escalated": d.escalated,
            "escalation_count": d.escalation_count,
            "escalation_reason": d.escalation_reason,
            "routing_reason": d.routing_reason,
            "analysis_signals": d.analysis_signals_json,
            "total_latency_ms": d.total_latency_ms,
            "status": d.status,
            "created_at": d.created_at,
            "executions": execs_by_dec.get(d.id, []),
            "evaluations": evals_by_dec.get(d.id, []),
        }
        for d in decisions
    ]


@router.get("/routing-rules")
async def list_routing_rules(
    workspace_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    res = await db.execute(
        select(RoutingRule)
        .where(RoutingRule.workspace_id == ws.id)
        .order_by(RoutingRule.priority.asc(), RoutingRule.created_at.asc())
    )
    return res.scalars().all()


@router.post("/routing-rules", status_code=status.HTTP_201_CREATED)
async def create_routing_rule(
    payload: RoutingRuleCreate,
    workspace_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    if payload.local_max_complexity >= payload.balanced_max_complexity:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="local_max_complexity must be less than balanced_max_complexity.",
        )
    rule = RoutingRule(workspace_id=ws.id, **payload.model_dump())
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return rule


@router.patch("/routing-rules/{rule_id}")
async def update_routing_rule(
    rule_id: str,
    payload: RoutingRuleUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(RoutingRule).where(RoutingRule.id == rule_id))
    rule = res.scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routing rule not found.")
    await get_user_workspace(rule.workspace_id, current_user, db)

    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(rule, k, v)
    if rule.local_max_complexity >= rule.balanced_max_complexity:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="local_max_complexity must be less than balanced_max_complexity.",
        )
    await db.commit()
    await db.refresh(rule)
    return rule


@router.delete("/routing-rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_routing_rule(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(RoutingRule).where(RoutingRule.id == rule_id))
    rule = res.scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routing rule not found.")
    await get_user_workspace(rule.workspace_id, current_user, db)
    await db.delete(rule)
    await db.commit()
    return None

