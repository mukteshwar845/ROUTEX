import math
import re
from typing import Any

from app.providers.base import estimate_token_count
from app.routing.types import AnalysisResult

CODE_BLOCK_RE = re.compile(r"```[\s\S]*?```", re.MULTILINE)
CODE_SYNTAX_RE = re.compile(
    r"(\bdef\s+\w+\(|\bclass\s+\w+|\bfunction\s+\w+|\bSELECT\s+.+\s+FROM\b|\bimport\s+\w+|=>|\{\s*\n|Traceback \(most recent call last\)|Exception:|Error:)",
    re.IGNORECASE,
)
MATH_RE = re.compile(r"(\$\$[\s\S]+?\$\$|\\frac|\\sum|\\int|\btheorem\b|\bprove\b|\bequation\b|\bmatrix\b|\bderivative\b)", re.IGNORECASE)
JSON_REQUEST_RE = re.compile(r"\b(json|schema|structured output|yaml|csv format)\b", re.IGNORECASE)

CATEGORY_WEIGHTS: list[tuple[str, re.Pattern[str], int]] = [
    (
        "debugging",
        re.compile(r"\b(debug|fix|bug|traceback|stack trace|exception|segfault|crash|failing test|not working|500 error)\b", re.IGNORECASE),
        22,
    ),
    (
        "coding",
        re.compile(r"\b(write code|implement|refactor|algorithm|typescript|python|react|fastapi|sql query|api endpoint|unit test|regex|dockerfile)\b", re.IGNORECASE),
        20,
    ),
    (
        "math_reasoning",
        re.compile(r"\b(prove|theorem|calculate|optimize|probability|integral|derivative|complexity analysis|big-o|linear algebra)\b", re.IGNORECASE),
        24,
    ),
    (
        "strategy_planning",
        re.compile(r"\b(strategy|architect|architecture|system design|trade-?off|roadmap|recommend|evaluate options|compare.*and recommend|migration plan)\b", re.IGNORECASE),
        22,
    ),
    (
        "document_analysis",
        re.compile(r"\b(analy[sz]e.*(document|report|file|csv|pdf)|attached|uploaded|from the document)\b", re.IGNORECASE),
        14,
    ),
    (
        "summarization",
        re.compile(r"\b(summar(?:y|i[sz]e|i[sz]ation)|tldr|tl;dr|key takeaways|condense|recap|brief overview)\b", re.IGNORECASE),
        8,
    ),
    (
        "extraction",
        re.compile(r"\b(extract|parse|list all|pull out|find dates|entities|key-value)\b", re.IGNORECASE),
        4,
    ),
    (
        "classification",
        re.compile(r"\b(classify|categorize|sentiment|label|tag this|which category)\b", re.IGNORECASE),
        2,
    ),
    (
        "formatting",
        re.compile(r"\b(format|convert to|rewrite as|clean up|markdown table|bullet points)\b", re.IGNORECASE),
        2,
    ),
]


def analyze_request(
    prompt: str,
    history_tokens: int = 0,
    attachment_tokens: int = 0,
    has_images: bool = False,
    has_documents: bool = False,
) -> AnalysisResult:
    text = prompt.strip()
    prompt_tokens = estimate_token_count(text)
    context_tokens = prompt_tokens + history_tokens + attachment_tokens

    # 1. Determine category & base complexity
    category_scores: dict[str, int] = {}
    for cat, pattern, weight in CATEGORY_WEIGHTS:
        matches = pattern.findall(text)
        if matches:
            category_scores[cat] = len(matches) * weight

    if CODE_BLOCK_RE.search(text) or CODE_SYNTAX_RE.search(text):
        category_scores["coding"] = category_scores.get("coding", 0) + 18
        if any(w in text.lower() for w in ("error", "fix", "bug", "traceback", "fail")):
            category_scores["debugging"] = category_scores.get("debugging", 0) + 20

    if MATH_RE.search(text):
        category_scores["math_reasoning"] = category_scores.get("math_reasoning", 0) + 20

    if has_documents and not category_scores:
        category_scores["document_analysis"] = 16

    if category_scores:
        task_category = max(category_scores.items(), key=lambda item: item[1])[0]
    else:
        task_category = "general_qa"

    # 2. Compute multi-signal complexity score (0-100)
    score = 12.0  # Baseline for a simple request

    # Length & structural density
    word_count = len(text.split())
    sentence_count = max(1, len(re.split(r"[.!?]+", text)))
    score += min(18.0, math.log1p(word_count) * 4.2)
    score += min(8.0, sentence_count * 1.2)

    # Context / attached document burden
    if context_tokens > 1000:
        score += min(15.0, math.log2(context_tokens / 500.0) * 4.5)

    # Technical & reasoning depth signals
    has_code_block = bool(CODE_BLOCK_RE.search(text))
    has_code_syntax = bool(CODE_SYNTAX_RE.search(text))
    if has_code_block:
        score += 18.0
    elif has_code_syntax:
        score += 12.0

    if MATH_RE.search(text):
        score += 16.0

    reasoning_markers = len(
        re.findall(
            r"\b(why|how|compare|contrast|trade-?off|step[- ]by[- ]step|multi-step|edge case|security|scalability|concurrency|distributed|consensus|architecture|optimize|design|implement|prototype)\b",
            text,
            re.IGNORECASE,
        )
    )
    score += min(28.0, reasoning_markers * 6.0)

    # Multi-part indicator
    conjunction_parts = len(
        re.findall(r"(?:^|\n)\s*(?:\d+[\.\)]|[-*])\s+", text)
    ) + len(re.findall(r"\b(and also|additionally|furthermore|then recommend|as well as)\b", text, re.IGNORECASE))
    score += min(14.0, conjunction_parts * 4.0)

    # Simple task discount when short and clearly extraction/formatting/classification
    if task_category in ("extraction", "classification", "formatting") and word_count < 35 and reasoning_markers == 0:
        score = min(score, 28.0)
    elif task_category == "general_qa" and word_count < 20 and reasoning_markers == 0 and not has_documents:
        score = min(score, 26.0)

    # Boost for complex strategy/coding/debugging with architectural or multi-step reasoning
    if task_category in ("strategy_planning", "math_reasoning"):
        score = max(score, 62.0 if reasoning_markers < 2 else 74.0)
    elif task_category in ("coding", "debugging") and (has_code_block or reasoning_markers >= 2):
        score = max(score, 72.0 if reasoning_markers >= 2 else 55.0)

    complexity_score = int(max(1, min(100, round(score))))

    if complexity_score >= 70:
        reasoning_depth = "deep"
    elif complexity_score >= 35:
        reasoning_depth = "moderate"
    else:
        reasoning_depth = "shallow"

    # 3. Required capabilities
    capabilities: list[str] = ["chat"]
    if task_category in ("coding", "debugging") or CODE_BLOCK_RE.search(text):
        capabilities.append("code")
    if complexity_score >= 65 or task_category in ("math_reasoning", "strategy_planning"):
        capabilities.append("reasoning")
    if task_category in ("summarization", "document_analysis"):
        capabilities.append("summarization")
    if has_images:
        capabilities.append("vision")
    if context_tokens > 16000:
        capabilities.append("long_context")
    if JSON_REQUEST_RE.search(text):
        capabilities.append("json_mode")

    # 4. Expected output length heuristic
    if task_category in ("classification", "extraction"):
        expected_output = 180
    elif task_category in ("coding", "debugging", "strategy_planning"):
        expected_output = 900 if complexity_score >= 60 else 500
    elif task_category == "summarization":
        expected_output = 400
    else:
        expected_output = 250 if complexity_score < 35 else 600

    signals: dict[str, Any] = {
        "word_count": word_count,
        "sentence_count": sentence_count,
        "prompt_tokens_est": prompt_tokens,
        "history_tokens_est": history_tokens,
        "attachment_tokens_est": attachment_tokens,
        "reasoning_markers": reasoning_markers,
        "has_code_syntax": bool(CODE_BLOCK_RE.search(text) or CODE_SYNTAX_RE.search(text)),
        "has_math": bool(MATH_RE.search(text)),
        "multi_part_signals": conjunction_parts,
        "category_scores": category_scores,
    }

    return AnalysisResult(
        task_category=task_category,
        complexity_score=complexity_score,
        reasoning_depth=reasoning_depth,
        context_tokens_est=context_tokens,
        expected_output_tokens_est=expected_output,
        required_capabilities=list(dict.fromkeys(capabilities)),
        signals=signals,
    )

