import asyncio
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.models.entities import (
    AuditLog,
    CostRecord,
    LLMModel,
    ModelExecution,
    ModelProvider,
    QualityEvaluation,
    RoutingDecision,
    RoutingRule,
    TokenUsage,
)
from app.providers.base import ChatMessageInput, ProviderError, estimate_token_count
from app.providers.registry import provider_registry
from app.routing.analyzer import analyze_request
from app.routing.evaluator import evaluate_response_quality
from app.routing.policy import (
    TIER_ORDER,
    calculate_cost_usd,
    get_active_routing_rule,
    get_workspace_spend,
    load_available_models,
    select_baseline_model,
    select_candidate_model,
)
from app.routing.splitter import split_prompt_into_subtasks
from app.routing.types import EvaluationResult, ModelCandidate, SubTaskSpec

logger = get_logger(__name__)


@dataclass
class EngineEvent:
    event: str  # routing | delta | escalation | replace_content | metadata | error | done
    data: dict[str, Any]


@dataclass
class RoutedExecutionResult:
    content: str
    routing_decision_id: str
    selected_model_name: str | None
    selected_tier: str | None
    total_input_tokens: int
    total_output_tokens: int
    total_tokens: int
    total_cost_usd: float
    baseline_cost_usd: float
    total_latency_ms: float
    escalated: bool
    escalation_count: int
    was_split: bool
    is_partial: bool
    error_message: str | None
    metadata: dict[str, Any] = field(default_factory=dict)


class IntelligentRouterEngine:
    """
    Core 5-stage ROUTEX engine:
    1. Request Analysis
    2. Task Splitting (when multi-part)
    3. Cost-Optimal Model Selection (against configurable policy & registry)
    4. Execution / Streaming
    5. Quality Verification & Automatic Escalation
    """

    async def preview_route(
        self,
        db: AsyncSession,
        workspace_id: str,
        prompt: str,
        preference: str = "auto",
        history_tokens: int = 0,
        attachment_tokens: int = 0,
        has_images: bool = False,
        has_documents: bool = False,
    ) -> dict[str, Any]:
        analysis = analyze_request(
            prompt=prompt,
            history_tokens=history_tokens,
            attachment_tokens=attachment_tokens,
            has_images=has_images,
            has_documents=has_documents,
        )
        rule = await get_active_routing_rule(db, workspace_id)
        candidates = await load_available_models(db, analysis, include_unavailable=False)
        all_candidates = await load_available_models(db, analysis, include_unavailable=True)
        baseline = select_baseline_model(candidates or all_candidates)

        budget_exceeded = await self._is_budget_exceeded(db, workspace_id, rule)
        chosen, target_tier, reason = select_candidate_model(
            candidates=candidates,
            analysis=analysis,
            preference=preference,
            rule=rule,
            budget_exceeded=budget_exceeded,
        )

        subtasks = []
        if preference == "auto" and (not rule or rule.enable_task_splitting):
            local_max = rule.local_max_complexity if rule else settings.DEFAULT_LOCAL_MAX_COMPLEXITY
            bal_max = rule.balanced_max_complexity if rule else settings.DEFAULT_BALANCED_MAX_COMPLEXITY
            subtasks = split_prompt_into_subtasks(
                prompt,
                local_max=local_max,
                balanced_max=bal_max,
                enable_splitting=True,
                attachment_tokens=attachment_tokens,
                has_documents=has_documents,
            )

        return {
            "analysis": {
                "task_category": analysis.task_category,
                "complexity_score": analysis.complexity_score,
                "reasoning_depth": analysis.reasoning_depth,
                "context_tokens_est": analysis.context_tokens_est,
                "expected_output_tokens_est": analysis.expected_output_tokens_est,
                "required_capabilities": analysis.required_capabilities,
                "signals": analysis.signals,
                "classification_method": analysis.classification_method,
            },
            "selected_model": {
                "model_id": chosen.model_id,
                "display_name": chosen.display_name,
                "model_identifier": chosen.model_identifier,
                "provider_name": chosen.provider_name,
                "tier": chosen.tier,
                "estimated_cost_usd": chosen.estimated_cost_usd,
            }
            if chosen
            else None,
            "target_tier": target_tier,
            "routing_reason": reason,
            "baseline_model": {
                "model_id": baseline.model_id,
                "display_name": baseline.display_name,
                "estimated_cost_usd": baseline.estimated_cost_usd,
            }
            if baseline
            else None,
            "available_candidate_count": len(candidates),
            "subtasks": [
                {
                    "index": st.index,
                    "title": st.title,
                    "task_category": st.task_category,
                    "complexity_score": st.complexity_score,
                    "recommended_tier": st.recommended_tier,
                    "depends_on": st.depends_on,
                }
                for st in subtasks
            ],
        }

    async def _is_budget_exceeded(
        self, db: AsyncSession, workspace_id: str, rule: RoutingRule | None
    ) -> bool:
        if not rule:
            return False
        if rule.daily_budget_usd is not None:
            daily_spend = await get_workspace_spend(db, workspace_id, days=1)
            if daily_spend >= rule.daily_budget_usd:
                return True
        if rule.monthly_budget_usd is not None:
            monthly_spend = await get_workspace_spend(db, workspace_id, days=30)
            if monthly_spend >= rule.monthly_budget_usd:
                return True
        return False

    async def _get_provider_record(self, db: AsyncSession, provider_id: str) -> ModelProvider:
        res = await db.execute(select(ModelProvider).where(ModelProvider.id == provider_id))
        return res.scalar_one()

    async def _record_execution_metrics(
        self,
        db: AsyncSession,
        workspace_id: str,
        user_id: str,
        decision: RoutingDecision,
        candidate: ModelCandidate,
        baseline: ModelCandidate | None,
        subtask_index: int,
        attempt_number: int,
        status: str,
        input_tokens: int,
        output_tokens: int,
        latency_ms: float,
        usage_source: str,
        evaluation: EvaluationResult | None = None,
        error_message: str | None = None,
        record_baseline: bool = True,
    ) -> tuple[float, float]:
        actual_cost = calculate_cost_usd(
            input_tokens,
            output_tokens,
            candidate.input_price_per_1m,
            candidate.output_price_per_1m,
        )
        baseline_cost = (
            calculate_cost_usd(
                input_tokens,
                output_tokens,
                baseline.input_price_per_1m,
                baseline.output_price_per_1m,
            )
            if (baseline and record_baseline)
            else (actual_cost if record_baseline else 0.0)
        )
        cost_basis = "measured" if usage_source == "provider_reported" else "estimated"

        exec_row = ModelExecution(
            routing_decision_id=decision.id,
            subtask_index=subtask_index,
            model_id=candidate.model_id,
            model_identifier=candidate.model_identifier,
            provider_name=candidate.provider_name,
            tier=candidate.tier,
            attempt_number=attempt_number,
            status=status,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            total_tokens=input_tokens + output_tokens,
            cost_usd=actual_cost,
            cost_basis=cost_basis,
            latency_ms=latency_ms,
            error_message=error_message,
        )
        db.add(exec_row)
        await db.flush()

        if input_tokens or output_tokens:
            db.add(
                TokenUsage(
                    workspace_id=workspace_id,
                    user_id=user_id,
                    execution_id=exec_row.id,
                    model_id=candidate.model_id,
                    model_identifier=candidate.model_identifier,
                    tier=candidate.tier,
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    total_tokens=input_tokens + output_tokens,
                )
            )
            db.add(
                CostRecord(
                    workspace_id=workspace_id,
                    user_id=user_id,
                    execution_id=exec_row.id,
                    model_id=candidate.model_id,
                    baseline_model_id=baseline.model_id if baseline else None,
                    actual_cost_usd=actual_cost,
                    baseline_estimated_cost_usd=baseline_cost,
                    cost_basis=cost_basis,
                )
            )

        if evaluation is not None:
            db.add(
                QualityEvaluation(
                    routing_decision_id=decision.id,
                    execution_id=exec_row.id,
                    evaluation_method=evaluation.evaluation_method,
                    passed=evaluation.passed,
                    confidence=evaluation.confidence,
                    score=evaluation.score,
                    checks_json=[
                        {"name": c.name, "passed": c.passed, "detail": c.detail}
                        for c in evaluation.checks
                    ],
                    notes=evaluation.notes,
                )
            )

        # Update rolling latency on model
        model_res = await db.execute(select(LLMModel).where(LLMModel.id == candidate.model_id))
        model_row = model_res.scalar_one_or_none()
        if model_row and latency_ms > 0:
            if model_row.avg_latency_ms is None:
                model_row.avg_latency_ms = round(latency_ms, 2)
            else:
                model_row.avg_latency_ms = round((model_row.avg_latency_ms * 0.7) + (latency_ms * 0.3), 2)

        return actual_cost, baseline_cost

    def _next_escalation_tier(self, current_tier: str) -> str | None:
        if current_tier not in TIER_ORDER:
            return None
        idx = TIER_ORDER.index(current_tier)
        if idx + 1 < len(TIER_ORDER):
            return TIER_ORDER[idx + 1]
        return None

    async def execute_stream(
        self,
        db: AsyncSession,
        workspace_id: str,
        user_id: str,
        conversation_id: str | None,
        prompt: str,
        messages: list[ChatMessageInput],
        preference: str = "auto",
        explicit_model_id: str | None = None,
        attachment_tokens: int = 0,
        has_images: bool = False,
        has_documents: bool = False,
        cancel_event: asyncio.Event | None = None,
    ) -> AsyncIterator[EngineEvent]:
        overall_start = time.perf_counter()
        history_tokens = sum(estimate_token_count(m.content) for m in messages[:-1])
        analysis = analyze_request(
            prompt=prompt,
            history_tokens=history_tokens,
            attachment_tokens=attachment_tokens,
            has_images=has_images,
            has_documents=has_documents,
        )

        rule = await get_active_routing_rule(db, workspace_id)
        candidates = await load_available_models(db, analysis, include_unavailable=False)
        all_candidates = await load_available_models(db, analysis, include_unavailable=True)
        baseline = select_baseline_model(candidates or all_candidates)
        budget_exceeded = await self._is_budget_exceeded(db, workspace_id, rule)

        # Handle explicit model ID override if provided (e.g. "Retry with another model")
        forced_candidate: ModelCandidate | None = None
        if explicit_model_id:
            for c in candidates:
                if c.model_id == explicit_model_id or c.model_identifier == explicit_model_id:
                    forced_candidate = c
                    break
            if forced_candidate is None:
                yield EngineEvent(
                    event="error",
                    data={
                        "error": "Selected model is not currently connected or available.",
                        "code": "model_unavailable",
                    },
                )
                return

        if not candidates:
            yield EngineEvent(
                event="error",
                data={
                    "error": (
                        "No LLM providers are currently connected and available. "
                        "Start Ollama locally or configure a cloud API key (OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY) "
                        "and refresh provider status on the Explore Models page."
                    ),
                    "code": "no_models_available",
                },
            )
            return

        # Check multi-part splitting (only in auto mode and without explicit model override)
        local_max = rule.local_max_complexity if rule else settings.DEFAULT_LOCAL_MAX_COMPLEXITY
        bal_max = rule.balanced_max_complexity if rule else settings.DEFAULT_BALANCED_MAX_COMPLEXITY
        enable_split = (
            preference == "auto"
            and explicit_model_id is None
            and (rule.enable_task_splitting if rule else True)
        )
        subtasks = split_prompt_into_subtasks(
            prompt=prompt,
            local_max=local_max,
            balanced_max=bal_max,
            enable_splitting=enable_split,
            attachment_tokens=attachment_tokens,
            has_documents=has_documents,
        )

        if forced_candidate:
            initial_candidate = forced_candidate
            target_tier = forced_candidate.tier
            routing_reason = f"Explicit model override: '{forced_candidate.display_name}'."
        else:
            initial_candidate, target_tier, routing_reason = select_candidate_model(
                candidates=candidates,
                analysis=analysis,
                preference=preference,
                rule=rule,
                budget_exceeded=budget_exceeded,
            )

        if not initial_candidate:
            yield EngineEvent(
                event="error",
                data={"error": routing_reason, "code": "no_matching_model"},
            )
            return

        is_override = bool(explicit_model_id or preference != "auto")
        req_mode = "manual_model" if explicit_model_id else (f"manual_{preference}" if preference != "auto" else "auto")

        decision = RoutingDecision(
            workspace_id=workspace_id,
            user_id=user_id,
            conversation_id=conversation_id,
            request_mode=req_mode,
            prompt_preview=prompt[:280],
            task_category=analysis.task_category,
            complexity_score=analysis.complexity_score,
            reasoning_depth=analysis.reasoning_depth,
            context_tokens_est=analysis.context_tokens_est,
            expected_output_tokens_est=analysis.expected_output_tokens_est,
            required_capabilities_json=analysis.required_capabilities,
            selected_model_id=initial_candidate.model_id,
            selected_model_name=initial_candidate.display_name,
            selected_tier=initial_candidate.tier,
            baseline_model_id=baseline.model_id if baseline else None,
            baseline_model_name=baseline.display_name if baseline else None,
            was_split=len(subtasks) >= 2,
            subtasks_json=[],
            routing_reason=routing_reason,
            analysis_signals_json=analysis.signals,
            status="running",
        )
        db.add(decision)
        await db.flush()

        if is_override:
            db.add(
                AuditLog(
                    user_id=user_id,
                    workspace_id=workspace_id,
                    action="routing.manual_override",
                    resource_type="routing_decision",
                    resource_id=decision.id,
                    details_json={
                        "request_mode": req_mode,
                        "selected_model": initial_candidate.display_name,
                        "selected_tier": initial_candidate.tier,
                        "prompt_preview": prompt[:120],
                    },
                )
            )

        alternatives = [
            {
                "model_id": c.model_id,
                "display_name": c.display_name,
                "tier": c.tier,
                "provider_name": c.provider_name,
                "estimated_cost_usd": round(c.estimated_cost_usd, 8),
            }
            for c in sorted(candidates, key=lambda x: x.estimated_cost_usd)
            if c.model_id != initial_candidate.model_id
        ][:4]
        complexity_level = (
            "low"
            if analysis.complexity_score <= 34
            else ("medium" if analysis.complexity_score <= 69 else "high")
        )

        # Emit initial routing decision event
        yield EngineEvent(
            event="routing",
            data={
                "routing_decision_id": decision.id,
                "task_category": analysis.task_category,
                "complexity_score": analysis.complexity_score,
                "reasoning_depth": analysis.reasoning_depth,
                "required_capabilities": analysis.required_capabilities,
                "selected_model": initial_candidate.display_name,
                "selected_model_identifier": initial_candidate.model_identifier,
                "provider": initial_candidate.provider_name,
                "tier": initial_candidate.tier,
                "routing_reason": routing_reason,
                "was_split": len(subtasks) >= 2,
                "subtasks": [
                    {
                        "index": s.index,
                        "title": s.title,
                        "category": s.task_category,
                        "complexity": s.complexity_score,
                        "tier": s.recommended_tier,
                    }
                    for s in subtasks
                ],
            },
        )

        # BRANCH A: Multi-part task splitting execution
        if len(subtasks) >= 2:
            async for ev in self._execute_split_subtasks(
                db=db,
                decision=decision,
                subtasks=subtasks,
                candidates=candidates,
                baseline=baseline,
                rule=rule,
                base_messages=messages,
                workspace_id=workspace_id,
                user_id=user_id,
                overall_start=overall_start,
                cancel_event=cancel_event,
                alternatives=alternatives,
                complexity_level=complexity_level,
                original_prompt=prompt[:500],
            ):
                yield ev
            return

        # BRANCH B: Single-request streaming execution with quality verification & escalation
        max_escalations = rule.max_escalations if rule else settings.DEFAULT_MAX_ESCALATIONS
        if preference != "auto" or explicit_model_id:
            max_escalations = 0  # Respect explicit manual selection

        min_quality = rule.min_quality_score if rule else 0.65
        excluded_ids: set[str] = set()
        failed_provider_ids: set[str] = set()
        current_candidate: ModelCandidate | None = initial_candidate
        attempt = 0
        escalation_count = 0
        escalation_reasons: list[str] = []

        best_content = ""
        best_score = -1.0
        best_passed = False
        best_candidate = initial_candidate
        best_eval: EvaluationResult | None = None
        final_usage_source = "estimated"
        attempt_history: list[dict[str, Any]] = []
        total_in = 0
        total_out = 0
        total_cost = 0.0
        total_baseline_cost = 0.0
        was_cancelled = False
        final_error: str | None = None

        while current_candidate is not None:
            attempt += 1
            attempt_start = time.perf_counter()
            provider_rec = await self._get_provider_record(db, current_candidate.provider_id)
            adapter = provider_registry.get_adapter(provider_rec)

            attempt_content = ""
            in_tok = 0
            out_tok = 0
            usage_source = "estimated"
            attempt_failed = False
            attempt_err: str | None = None

            try:
                async for chunk in adapter.stream_completion(
                    model=current_candidate.model_identifier,
                    messages=messages,
                    cancel_event=cancel_event,
                ):
                    if cancel_event and cancel_event.is_set():
                        was_cancelled = True
                        break
                    if chunk.delta:
                        attempt_content += chunk.delta
                        yield EngineEvent(event="delta", data={"delta": chunk.delta})
                    if chunk.done:
                        in_tok = chunk.input_tokens
                        out_tok = chunk.output_tokens
                        usage_source = chunk.usage_source
            except ProviderError as exc:
                attempt_failed = True
                attempt_err = exc.message
                logger.warning(
                    "provider_stream_error",
                    provider=current_candidate.provider_name,
                    model=current_candidate.model_identifier,
                    error=exc.message,
                )
            except Exception as exc:
                attempt_failed = True
                attempt_err = str(exc)

            attempt_latency = (time.perf_counter() - attempt_start) * 1000
            if not in_tok and attempt_content:
                in_tok = sum(estimate_token_count(m.content) for m in messages)
            if not out_tok and attempt_content:
                out_tok = estimate_token_count(attempt_content)

            if was_cancelled:
                c_actual, c_base = await self._record_execution_metrics(
                    db=db,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    decision=decision,
                    candidate=current_candidate,
                    baseline=baseline,
                    subtask_index=0,
                    attempt_number=attempt,
                    status="cancelled",
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    latency_ms=attempt_latency,
                    usage_source=usage_source,
                    error_message="Generation stopped by user.",
                )
                total_in += in_tok
                total_out += out_tok
                total_cost += c_actual
                total_baseline_cost += c_base
                best_content = attempt_content
                best_candidate = current_candidate
                final_error = "Stopped by user"
                break

            if attempt_failed and not attempt_content:
                await self._record_execution_metrics(
                    db=db,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    decision=decision,
                    candidate=current_candidate,
                    baseline=baseline,
                    subtask_index=0,
                    attempt_number=attempt,
                    status="failed",
                    input_tokens=0,
                    output_tokens=0,
                    latency_ms=attempt_latency,
                    usage_source="estimated",
                    error_message=attempt_err,
                    record_baseline=False,
                )
                attempt_history.append(
                    {
                        "attempt": attempt,
                        "model_name": current_candidate.display_name,
                        "tier": current_candidate.tier,
                        "status": "failed",
                        "tokens": 0,
                        "cost_usd": 0.0,
                        "latency_ms": round(attempt_latency, 2),
                        "quality_score": 0.0,
                        "reason": attempt_err,
                    }
                )
                excluded_ids.add(current_candidate.model_id)
                failed_provider_ids.add(current_candidate.provider_id)
                if escalation_count < max_escalations:
                    next_tier = self._next_escalation_tier(current_candidate.tier) or current_candidate.tier
                    healthy_candidates = [c for c in candidates if c.provider_id not in failed_provider_ids]
                    nxt, _, _ = select_candidate_model(
                        candidates=healthy_candidates or candidates,
                        analysis=analysis,
                        preference="auto",
                        rule=rule,
                        min_tier=next_tier,
                        excluded_model_ids=excluded_ids,
                    )
                    if nxt:
                        escalation_count += 1
                        reason = f"Provider error on {current_candidate.display_name}: {attempt_err}"
                        escalation_reasons.append(reason)
                        yield EngineEvent(
                            event="escalation",
                            data={
                                "from_model": current_candidate.display_name,
                                "to_model": nxt.display_name,
                                "from_tier": current_candidate.tier,
                                "to_tier": nxt.tier,
                                "reason": reason,
                                "attempt": attempt + 1,
                            },
                        )
                        current_candidate = nxt
                        continue
                final_error = attempt_err or "Model execution failed."
                break

            # Evaluate quality and check whether an escalation target exists
            evaluation = evaluate_response_quality(
                prompt=prompt,
                response_text=attempt_content,
                analysis=analysis,
                min_quality_score=min_quality,
            )
            nxt: ModelCandidate | None = None
            if not evaluation.passed and escalation_count < max_escalations:
                next_tier = self._next_escalation_tier(current_candidate.tier)
                if next_tier:
                    excluded_ids.add(current_candidate.model_id)
                    nxt, _, _ = select_candidate_model(
                        candidates=candidates,
                        analysis=analysis,
                        preference="auto",
                        rule=rule,
                        min_tier=next_tier,
                        excluded_model_ids=excluded_ids,
                    )

            will_escalate = nxt is not None
            exec_status = "escalated" if will_escalate else "completed"

            c_actual, c_base = await self._record_execution_metrics(
                db=db,
                workspace_id=workspace_id,
                user_id=user_id,
                decision=decision,
                candidate=current_candidate,
                baseline=baseline,
                subtask_index=0,
                attempt_number=attempt,
                status=exec_status,
                input_tokens=in_tok,
                output_tokens=out_tok,
                latency_ms=attempt_latency,
                usage_source=usage_source,
                evaluation=evaluation,
                error_message=attempt_err,
                record_baseline=not will_escalate,
            )
            attempt_history.append(
                {
                    "attempt": attempt,
                    "model_name": current_candidate.display_name,
                    "tier": current_candidate.tier,
                    "status": exec_status,
                    "tokens": in_tok + out_tok,
                    "cost_usd": round(c_actual, 8),
                    "latency_ms": round(attempt_latency, 2),
                    "quality_score": evaluation.score,
                    "reason": evaluation.notes,
                }
            )
            total_in += in_tok
            total_out += out_tok
            total_cost += c_actual
            total_baseline_cost += c_base

            if (evaluation.passed and not best_passed) or (
                evaluation.passed == best_passed and evaluation.score > best_score
            ):
                best_passed = evaluation.passed
                best_score = evaluation.score
                best_content = attempt_content
                best_candidate = current_candidate
                best_eval = evaluation
                final_usage_source = usage_source

            if not will_escalate or nxt is None:
                break

            escalation_count += 1
            reason = f"Quality score {evaluation.score:.2f} below {min_quality:.2f} ({evaluation.notes})"
            escalation_reasons.append(reason)
            yield EngineEvent(
                event="escalation",
                data={
                    "from_model": current_candidate.display_name,
                    "to_model": nxt.display_name,
                    "from_tier": current_candidate.tier,
                    "to_tier": nxt.tier,
                    "reason": reason,
                    "attempt": attempt + 1,
                },
            )
            yield EngineEvent(event="replace_content", data={"content": ""})
            current_candidate = nxt

        total_latency = (time.perf_counter() - overall_start) * 1000
        decision.selected_model_id = best_candidate.model_id
        decision.selected_model_name = best_candidate.display_name
        decision.selected_tier = best_candidate.tier
        decision.escalated = escalation_count > 0
        decision.escalation_count = escalation_count
        decision.escalation_reason = "; ".join(escalation_reasons) if escalation_reasons else None
        decision.total_latency_ms = round(total_latency, 2)
        decision.status = "cancelled" if was_cancelled else ("failed" if not best_content and final_error else "completed")
        await db.commit()

        if not best_content and final_error and not was_cancelled:
            yield EngineEvent(event="error", data={"error": final_error, "code": "execution_failed"})
            return

        metadata = {
            "routing_decision_id": decision.id,
            "original_prompt": prompt[:500],
            "request_mode": req_mode,
            "override_used": is_override,
            "model_id": best_candidate.model_id,
            "model_name": best_candidate.display_name,
            "model_identifier": best_candidate.model_identifier,
            "provider": best_candidate.provider_name,
            "tier": best_candidate.tier,
            "task_category": analysis.task_category,
            "complexity_score": analysis.complexity_score,
            "complexity_level": complexity_level,
            "reasoning_depth": analysis.reasoning_depth,
            "routing_reason": routing_reason,
            "input_tokens": total_in,
            "output_tokens": total_out,
            "total_tokens": total_in + total_out,
            "estimated_cost_usd": round(initial_candidate.estimated_cost_usd, 8),
            "cost_usd": round(total_cost, 8),
            "cost_basis": "measured" if final_usage_source == "provider_reported" else "estimated",
            "baseline_model": baseline.display_name if baseline else None,
            "baseline_estimated_cost_usd": round(total_baseline_cost, 8),
            "latency_ms": round(total_latency, 2),
            "escalated": escalation_count > 0,
            "escalation_count": escalation_count,
            "escalation_reason": decision.escalation_reason,
            "escalation_history": attempt_history,
            "alternative_models": alternatives,
            "was_split": False,
            "is_partial": was_cancelled,
            "quality_score": max(0.0, best_score) if best_score >= 0 else None,
            "validation_status": (
                "passed" if (best_eval and best_eval.passed) else ("failed" if best_eval else "not_run")
            ),
            "evaluation_method": best_eval.evaluation_method if best_eval else None,
            "validation_checks": (
                [{"name": c.name, "passed": c.passed, "detail": c.detail} for c in best_eval.checks]
                if best_eval
                else []
            ),
        }
        yield EngineEvent(event="metadata", data=metadata)
        yield EngineEvent(
            event="done",
            data={
                "content": best_content,
                "is_partial": was_cancelled,
                "error_message": final_error,
                "metadata": metadata,
            },
        )

    async def _execute_split_subtasks(
        self,
        db: AsyncSession,
        decision: RoutingDecision,
        subtasks: list[SubTaskSpec],
        candidates: list[ModelCandidate],
        baseline: ModelCandidate | None,
        rule: RoutingRule | None,
        base_messages: list[ChatMessageInput],
        workspace_id: str,
        user_id: str,
        overall_start: float,
        cancel_event: asyncio.Event | None,
        alternatives: list[dict[str, Any]] | None = None,
        complexity_level: str = "medium",
        original_prompt: str = "",
    ) -> AsyncIterator[EngineEvent]:
        context_prefix = "\n".join(
            f"{m.role.upper()}: {m.content[:1500]}" for m in base_messages[:-1][-4:]
        )

        # Group subtasks into independent waves (level 0: no deps, level 1: depends on earlier)
        independent = [s for s in subtasks if not s.depends_on]
        dependent = [s for s in subtasks if s.depends_on]

        subtask_outputs: dict[int, dict[str, Any]] = {}
        total_in = 0
        total_out = 0
        total_cost = 0.0
        total_base_cost = 0.0

        async def _run_one(st: SubTaskSpec, extra_context: str = "") -> dict[str, Any]:
            st_analysis = analyze_request(st.prompt)
            cand, _, st_reason = select_candidate_model(
                candidates=candidates,
                analysis=st_analysis,
                preference="auto",
                rule=rule,
            )
            if not cand:
                return {
                    "index": st.index,
                    "title": st.title,
                    "status": "failed",
                    "error": "No compatible model available",
                    "content": "",
                    "candidate": None,
                    "in_tok": 0,
                    "out_tok": 0,
                    "latency_ms": 0.0,
                    "usage_source": "estimated",
                    "reason": st_reason,
                }
            provider_rec = await self._get_provider_record(db, cand.provider_id)
            adapter = provider_registry.get_adapter(provider_rec)
            prompt_content = st.prompt
            if context_prefix:
                prompt_content = f"Conversation context:\n{context_prefix}\n\nTask:\n{st.prompt}"
            if extra_context:
                prompt_content = f"{prompt_content}\n\nResults from prior subtasks:\n{extra_context}"

            t0 = time.perf_counter()
            try:
                resp = await adapter.chat_completion(
                    model=cand.model_identifier,
                    messages=[ChatMessageInput(role="user", content=prompt_content)],
                )
                return {
                    "index": st.index,
                    "title": st.title,
                    "status": "completed",
                    "content": resp.content,
                    "candidate": cand,
                    "in_tok": resp.input_tokens,
                    "out_tok": resp.output_tokens,
                    "latency_ms": resp.latency_ms,
                    "usage_source": resp.usage_source,
                    "reason": st_reason,
                    "error": None,
                    "analysis": st_analysis,
                }
            except Exception as exc:
                return {
                    "index": st.index,
                    "title": st.title,
                    "status": "failed",
                    "content": "",
                    "candidate": cand,
                    "in_tok": 0,
                    "out_tok": 0,
                    "latency_ms": (time.perf_counter() - t0) * 1000,
                    "usage_source": "estimated",
                    "reason": st_reason,
                    "error": str(exc),
                    "analysis": st_analysis,
                }

        # Execute independent wave concurrently
        wave1_results = await asyncio.gather(*[_run_one(st) for st in independent])
        for res in wave1_results:
            subtask_outputs[res["index"]] = res

        # Execute dependent wave with wave1 outputs
        if dependent and not (cancel_event and cancel_event.is_set()):
            wave2_coros = []
            for st in dependent:
                dep_text = "\n\n".join(
                    f"[{subtask_outputs[d]['title']}]:\n{subtask_outputs[d]['content'] or subtask_outputs[d]['error']}"
                    for d in st.depends_on
                    if d in subtask_outputs
                )
                wave2_coros.append(_run_one(st, extra_context=dep_text))
            wave2_results = await asyncio.gather(*wave2_coros)
            for res in wave2_results:
                subtask_outputs[res["index"]] = res

        # Record metrics & assemble merged response
        subtask_records: list[dict[str, Any]] = []
        merged_sections: list[str] = []
        has_failures = False

        for st in subtasks:
            res = subtask_outputs[st.index]
            cand: ModelCandidate | None = res.get("candidate")
            if cand is not None:
                ev = (
                    evaluate_response_quality(st.prompt, res["content"], res["analysis"])
                    if res["status"] == "completed"
                    else None
                )
                c_act, c_base = await self._record_execution_metrics(
                    db=db,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    decision=decision,
                    candidate=cand,
                    baseline=baseline,
                    subtask_index=st.index,
                    attempt_number=1,
                    status=res["status"],
                    input_tokens=res["in_tok"],
                    output_tokens=res["out_tok"],
                    latency_ms=res["latency_ms"],
                    usage_source=res["usage_source"],
                    evaluation=ev,
                    error_message=res["error"],
                )
                total_in += res["in_tok"]
                total_out += res["out_tok"]
                total_cost += c_act
                total_base_cost += c_base

            subtask_records.append(
                {
                    "index": st.index,
                    "title": st.title,
                    "task_category": st.task_category,
                    "complexity_score": st.complexity_score,
                    "model_name": cand.display_name if cand else None,
                    "tier": cand.tier if cand else st.recommended_tier,
                    "status": res["status"],
                    "tokens": res["in_tok"] + res["out_tok"],
                    "latency_ms": round(res["latency_ms"], 2),
                    "error": res["error"],
                }
            )

            if res["status"] == "completed":
                model_label = cand.display_name if cand else "Unknown"
                merged_sections.append(f"### {st.title}\n*Routed to {model_label} ({cand.tier if cand else 'unknown'})*\n\n{res['content'].strip()}")
            else:
                has_failures = True
                merged_sections.append(
                    f"### {st.title}\n> **Subtask failed:** {res['error'] or 'Execution error'}"
                )

        final_content = "\n\n---\n\n".join(merged_sections)
        # Emit merged content smoothly over SSE
        chunk_size = 80
        for i in range(0, len(final_content), chunk_size):
            if cancel_event and cancel_event.is_set():
                break
            yield EngineEvent(event="delta", data={"delta": final_content[i : i + chunk_size]})

        total_latency = (time.perf_counter() - overall_start) * 1000
        decision.subtasks_json = subtask_records
        decision.total_latency_ms = round(total_latency, 2)
        decision.status = "partial" if has_failures else "completed"
        await db.commit()

        metadata = {
            "routing_decision_id": decision.id,
            "original_prompt": original_prompt,
            "request_mode": "auto",
            "override_used": False,
            "model_name": f"Multi-Model ({len(subtasks)} subtasks)",
            "tier": "split",
            "task_category": "multi_part",
            "complexity_score": decision.complexity_score,
            "complexity_level": complexity_level,
            "reasoning_depth": decision.reasoning_depth,
            "routing_reason": f"Split into {len(subtasks)} subtasks routed independently across tiers.",
            "input_tokens": total_in,
            "output_tokens": total_out,
            "total_tokens": total_in + total_out,
            "estimated_cost_usd": round(total_cost, 8),
            "cost_usd": round(total_cost, 8),
            "cost_basis": "measured",
            "baseline_model": baseline.display_name if baseline else None,
            "baseline_estimated_cost_usd": round(total_base_cost, 8),
            "latency_ms": round(total_latency, 2),
            "escalated": False,
            "escalation_count": 0,
            "escalation_history": [],
            "alternative_models": alternatives or [],
            "was_split": True,
            "subtasks": subtask_records,
            "is_partial": has_failures,
            "validation_status": "partial" if has_failures else "passed",
            "evaluation_method": "task_specific_structural_validator",
        }
        yield EngineEvent(event="metadata", data=metadata)
        yield EngineEvent(
            event="done",
            data={
                "content": final_content,
                "is_partial": has_failures,
                "error_message": "One or more subtasks failed." if has_failures else None,
                "metadata": metadata,
            },
        )

    async def execute_non_streaming(
        self,
        db: AsyncSession,
        workspace_id: str,
        user_id: str,
        prompt: str,
        preference: str = "auto",
        explicit_model_id: str | None = None,
    ) -> RoutedExecutionResult:
        content_parts: list[str] = []
        final_meta: dict[str, Any] = {}
        error_msg: str | None = None
        is_partial = False
        decision_id = ""

        async for ev in self.execute_stream(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
            conversation_id=None,
            prompt=prompt,
            messages=[ChatMessageInput(role="user", content=prompt)],
            preference=preference,
            explicit_model_id=explicit_model_id,
        ):
            if ev.event == "routing":
                decision_id = ev.data.get("routing_decision_id", "")
            elif ev.event == "delta":
                content_parts.append(ev.data.get("delta", ""))
            elif ev.event == "replace_content":
                content_parts = [ev.data.get("content", "")]
            elif ev.event == "error":
                error_msg = ev.data.get("error")
            elif ev.event == "done":
                final_meta = ev.data.get("metadata") or {}
                is_partial = bool(ev.data.get("is_partial"))
                if ev.data.get("content"):
                    content_parts = [ev.data["content"]]

        return RoutedExecutionResult(
            content="".join(content_parts),
            routing_decision_id=final_meta.get("routing_decision_id", decision_id),
            selected_model_name=final_meta.get("model_name"),
            selected_tier=final_meta.get("tier"),
            total_input_tokens=final_meta.get("input_tokens", 0),
            total_output_tokens=final_meta.get("output_tokens", 0),
            total_tokens=final_meta.get("total_tokens", 0),
            total_cost_usd=final_meta.get("cost_usd", 0.0),
            baseline_cost_usd=final_meta.get("baseline_estimated_cost_usd", 0.0),
            total_latency_ms=final_meta.get("latency_ms", 0.0),
            escalated=bool(final_meta.get("escalated")),
            escalation_count=int(final_meta.get("escalation_count", 0)),
            was_split=bool(final_meta.get("was_split")),
            is_partial=is_partial,
            error_message=error_msg,
            metadata=final_meta,
        )


router_engine = IntelligentRouterEngine()

