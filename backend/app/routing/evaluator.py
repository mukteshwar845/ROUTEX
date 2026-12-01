import json
import re

from app.routing.types import AnalysisResult, EvaluationCheck, EvaluationResult

REFUSAL_PATTERNS = [
    re.compile(r"\bi (?:cannot|can't|am unable to) (?:assist|help|complete|fulfill)\b", re.IGNORECASE),
    re.compile(r"\bas an ai(?: language model)?, i (?:cannot|don't have)\b", re.IGNORECASE),
]


def evaluate_response_quality(
    prompt: str,
    response_text: str,
    analysis: AnalysisResult,
    min_quality_score: float = 0.65,
) -> EvaluationResult:
    """
    Deterministic task-specific structural & completeness validator.
    Does not fabricate semantic correctness claims; clearly reports evaluation_method and confidence.
    """
    text = (response_text or "").strip()
    checks: list[EvaluationCheck] = []

    # 1. Non-empty & minimum substantive length
    min_chars = 8 if analysis.task_category in ("classification", "formatting") else 24
    non_empty = len(text) >= min_chars
    checks.append(
        EvaluationCheck(
            name="non_empty_substantive",
            passed=non_empty,
            detail=f"Response length {len(text)} chars (min {min_chars})",
        )
    )

    # 2. Refusal / failure check
    is_refusal = any(p.search(text) for p in REFUSAL_PATTERNS) and len(text) < 280
    checks.append(
        EvaluationCheck(
            name="no_false_refusal",
            passed=not is_refusal,
            detail="No unhelpful refusal detected" if not is_refusal else "Detected short refusal response",
        )
    )

    # 3. Balanced code fences & code presence for coding/debugging
    fence_count = text.count("```")
    fences_balanced = fence_count % 2 == 0
    checks.append(
        EvaluationCheck(
            name="balanced_markdown_fences",
            passed=fences_balanced,
            detail=f"Code fence count={fence_count} ({'balanced' if fences_balanced else 'unclosed truncation'})",
        )
    )

    code_failed = False
    if "code" in analysis.required_capabilities and analysis.task_category in ("coding", "debugging"):
        has_code = "```" in text or bool(re.search(r"(`[^`]+`|def |function |class |SELECT )", text))
        code_failed = not has_code
        checks.append(
            EvaluationCheck(
                name="contains_code_artifact",
                passed=has_code,
                detail="Contains code block or inline code" if has_code else "Expected code for coding task but none found",
            )
        )

    # 4. JSON format check when explicitly requested
    json_failed = False
    if "json_mode" in analysis.required_capabilities and "json" in prompt.lower():
        json_ok = False
        candidate = text
        fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, re.IGNORECASE)
        if fenced:
            candidate = fenced.group(1).strip()
        try:
            json.loads(candidate)
            json_ok = True
        except Exception:
            json_ok = False
        json_failed = not json_ok
        checks.append(
            EvaluationCheck(
                name="valid_json_format",
                passed=json_ok,
                detail="Valid JSON payload" if json_ok else "Invalid JSON despite JSON format request",
            )
        )

    # 5. Completeness relative to reasoning depth
    if analysis.reasoning_depth == "deep":
        enough_detail = len(text.split()) >= 35
        checks.append(
            EvaluationCheck(
                name="deep_reasoning_completeness",
                passed=enough_detail,
                detail=f"Word count {len(text.split())} for deep-reasoning prompt (min 35)",
            )
        )

    passed_count = sum(1 for c in checks if c.passed)
    score = round(passed_count / max(1, len(checks)), 3)

    # Critical failures force escalation even if average score looks high
    critical_fail = (not non_empty) or is_refusal or (not fences_balanced) or json_failed or code_failed
    overall_passed = (not critical_fail) and (score >= min_quality_score)

    return EvaluationResult(
        passed=overall_passed,
        score=score,
        confidence=0.78 if len(checks) >= 4 else 0.7,
        evaluation_method="task_specific_structural_validator",
        checks=checks,
        notes="; ".join(c.detail for c in checks if not c.passed) or "All structural quality checks passed.",
    )

