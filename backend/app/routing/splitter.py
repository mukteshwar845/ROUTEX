import re

from app.routing.analyzer import analyze_request
from app.routing.types import SubTaskSpec

NUMBERED_ITEM_RE = re.compile(r"(?:^|\n)\s*(?:\d+[\.\)]|[-*])\s+([^\n]+)")
ACTION_SPLIT_RE = re.compile(
    r",\s*(?:and\s+then\s+|then\s+|and\s+)?(?=(?:summari[sz]e|extract|list|identify|explain|write|implement|fix|recommend|compare|analy[sz]e|create|design|generate|format|translate|calculate|compute|evaluate|verify|inspect|review|draft|outline|check)\b)",
    re.IGNORECASE,
)


def _tier_for_complexity(score: int, local_max: int = 34, balanced_max: int = 69) -> str:
    if score <= local_max:
        return "local"
    if score <= balanced_max:
        return "balanced"
    return "premium"


def split_prompt_into_subtasks(
    prompt: str,
    local_max: int = 34,
    balanced_max: int = 69,
    enable_splitting: bool = True,
    attachment_tokens: int = 0,
    has_documents: bool = False,
) -> list[SubTaskSpec]:
    if not enable_splitting:
        return []

    text = prompt.strip()
    raw_parts: list[str] = []

    # Case 1: Explicit numbered or bulleted tasks
    numbered = [m.group(1).strip() for m in NUMBERED_ITEM_RE.finditer(text) if len(m.group(1).strip()) > 8]
    if 2 <= len(numbered) <= 5:
        raw_parts = numbered
    else:
        # Case 2: Multi-verb sentence like "Summarise this report, extract important dates, and recommend a strategy."
        # Only split if prompt isn't a single code snippet
        if "```" not in text and len(text) < 1200:
            clauses = [c.strip(" .;") for c in ACTION_SPLIT_RE.split(text) if len(c.strip(" .;")) > 8]
            if 2 <= len(clauses) <= 4:
                raw_parts = clauses

    if len(raw_parts) < 2:
        return []

    subtasks: list[SubTaskSpec] = []
    distinct_categories = set()
    distinct_tiers = set()

    for idx, part in enumerate(raw_parts):
        sub_analysis = analyze_request(
            part,
            history_tokens=0,
            attachment_tokens=attachment_tokens // max(1, len(raw_parts)),
            has_documents=has_documents,
        )
        tier = _tier_for_complexity(sub_analysis.complexity_score, local_max, balanced_max)
        distinct_categories.add(sub_analysis.task_category)
        distinct_tiers.add(tier)

        # Synthesis/strategy/summary subtasks at the end depend on earlier analysis/extraction/calculation subtasks
        depends_on: list[int] = []
        if idx > 0 and sub_analysis.task_category in (
            "strategy_planning",
            "formatting",
            "summarization",
        ) and any(
            st.task_category
            in ("extraction", "summarization", "document_analysis", "math_reasoning", "general_qa")
            for st in subtasks
        ):
            depends_on = [st.index for st in subtasks]

        title = part[:60] + ("..." if len(part) > 60 else "")
        subtasks.append(
            SubTaskSpec(
                index=idx,
                title=title,
                prompt=part,
                task_category=sub_analysis.task_category,
                complexity_score=sub_analysis.complexity_score,
                required_capabilities=sub_analysis.required_capabilities,
                depends_on=depends_on,
                recommended_tier=tier,
            )
        )

    # Only treat as a genuine multi-part split if tasks differ in category or tier (avoids unnecessary overhead)
    if len(distinct_categories) < 2 and len(distinct_tiers) < 2 and len(subtasks) < 3:
        return []

    return subtasks

