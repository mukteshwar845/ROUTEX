import json

import httpx
import pytest
import respx

from app.providers.base import ChatMessageInput
from app.providers.ollama import OllamaProvider
from app.providers.openai_compat import OpenAICompatibleProvider
from app.routing.analyzer import analyze_request
from app.routing.evaluator import evaluate_response_quality
from app.routing.policy import calculate_cost_usd, select_candidate_model
from app.routing.splitter import split_prompt_into_subtasks
from app.routing.types import ModelCandidate


def test_complexity_scoring_differentiates_simple_vs_complex():
    simple = analyze_request("Extract the dates from: Launch is 2026-05-01.")
    complex_code = analyze_request(
        "Design a distributed rate limiter architecture in Python using Redis Lua scripts, "
        "compare token bucket vs sliding window trade-offs, and analyze concurrency edge cases.\n"
        "```python\ndef check_limit(key: str):\n    pass\n```"
    )
    assert simple.complexity_score < 35
    assert simple.reasoning_depth == "shallow"
    assert complex_code.complexity_score >= 65
    assert complex_code.reasoning_depth == "deep"
    assert "code" in complex_code.required_capabilities


def test_task_splitting_decomposes_multipart_prompt():
    prompt = "Summarise this report, extract important dates, and recommend a strategy."
    subtasks = split_prompt_into_subtasks(prompt, enable_splitting=True, has_documents=True)
    assert len(subtasks) == 3
    categories = [s.task_category for s in subtasks]
    assert "summarization" in categories
    assert "extraction" in categories
    assert "strategy_planning" in categories
    # Strategy subtask should depend on earlier extraction/summarization subtasks
    strategy_task = [s for s in subtasks if s.task_category == "strategy_planning"][0]
    assert len(strategy_task.depends_on) >= 1

    dataset_prompt = (
        "Analyse this dataset, calculate important statistics, identify trends, and generate a summary."
    )
    ds_subtasks = split_prompt_into_subtasks(dataset_prompt, enable_splitting=True, has_documents=True)
    assert len(ds_subtasks) == 4
    assert len(ds_subtasks[-1].depends_on) >= 1


def test_cost_calculation_and_cheapest_suitable_selection():
    cost = calculate_cost_usd(1000, 500, input_price_per_1m=0.15, output_price_per_1m=0.60)
    assert cost == pytest.approx(0.00045, rel=1e-6)

    candidates = [
        ModelCandidate(
            model_id="m1",
            provider_id="p1",
            provider_name="ollama",
            provider_type="ollama",
            model_identifier="llama3.2:3b",
            display_name="Llama 3.2 3B",
            tier="local",
            capabilities=["chat", "extraction"],
            context_window=32768,
            input_price_per_1m=0.0,
            output_price_per_1m=0.0,
            quality_score_prior=0.72,
            avg_latency_ms=120,
            estimated_cost_usd=0.0,
        ),
        ModelCandidate(
            model_id="m2",
            provider_id="p2",
            provider_name="openai",
            provider_type="openai",
            model_identifier="gpt-4o-mini",
            display_name="GPT-4o mini",
            tier="balanced",
            capabilities=["chat", "code", "summarization"],
            context_window=128000,
            input_price_per_1m=0.15,
            output_price_per_1m=0.60,
            quality_score_prior=0.85,
            avg_latency_ms=400,
            estimated_cost_usd=0.0002,
        ),
        ModelCandidate(
            model_id="m3",
            provider_id="p2",
            provider_name="openai",
            provider_type="openai",
            model_identifier="gpt-4o",
            display_name="GPT-4o",
            tier="premium",
            capabilities=["chat", "code", "reasoning"],
            context_window=128000,
            input_price_per_1m=2.50,
            output_price_per_1m=10.00,
            quality_score_prior=0.94,
            avg_latency_ms=900,
            estimated_cost_usd=0.004,
        ),
    ]

    simple_analysis = analyze_request("Extract dates from this text.")
    chosen, tier, _ = select_candidate_model(candidates, simple_analysis, preference="auto")
    assert chosen is not None
    assert tier == "local"
    assert chosen.model_id == "m1"

    hard_analysis = analyze_request(
        "Design a distributed consensus protocol, compare Raft vs Paxos trade-offs, and implement a Python prototype."
    )
    chosen_hard, tier_hard, _ = select_candidate_model(candidates, hard_analysis, preference="auto")
    assert chosen_hard is not None
    assert tier_hard == "premium"
    assert chosen_hard.model_id == "m3"

    # Capability satisfaction: if local lacks 'code', auto mode upgrades to balanced model with 'code'
    simple_code = analyze_request("Write code to reverse a string.")
    simple_code.complexity_score = 20  # force target tier = local
    chosen_cap, tier_cap, _ = select_candidate_model(candidates, simple_code, preference="auto")
    assert chosen_cap is not None
    assert tier_cap == "balanced"
    assert chosen_cap.model_id == "m2"


def test_quality_evaluator_flags_unclosed_code_and_invalid_json():
    code_analysis = analyze_request("Write a Python function to sort numbers.")
    bad_code_eval = evaluate_response_quality(
        "Write a Python function to sort numbers.",
        "Here is the code:\n```python\ndef sort_nums(x):\n    return sorted(x)",
        code_analysis,
    )
    assert not bad_code_eval.passed

    json_analysis = analyze_request("Return a JSON object with keys name and age.")
    bad_json_eval = evaluate_response_quality(
        "Return a JSON object with keys name and age.",
        "Sure! Here is invalid json: {name: Alice}",
        json_analysis,
    )
    assert not bad_json_eval.passed

    good_json_eval = evaluate_response_quality(
        "Return a JSON object with keys name and age.",
        '{"name": "Alice", "age": 30}',
        json_analysis,
    )
    assert good_json_eval.passed


@pytest.mark.asyncio
async def test_ollama_and_openai_provider_http_parsing():
    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(
            return_value=httpx.Response(
                200,
                json={
                    "message": {"content": "Hello from local Ollama"},
                    "prompt_eval_count": 12,
                    "eval_count": 6,
                    "done_reason": "stop",
                },
            )
        )
        ollama = OllamaProvider("http://localhost:11434")
        resp = await ollama.chat_completion(
            "llama3.2:3b", [ChatMessageInput(role="user", content="Hi")]
        )
        assert resp.content == "Hello from local Ollama"
        assert resp.input_tokens == 12
        assert resp.output_tokens == 6
        assert resp.usage_source == "provider_reported"

        stream_lines = "\n".join(
            [
                json.dumps({"choices": [{"delta": {"content": "Hello "}}]}),
                json.dumps({"choices": [{"delta": {"content": "world"}, "finish_reason": "stop"}]}),
                json.dumps({"choices": [], "usage": {"prompt_tokens": 10, "completion_tokens": 2}}),
                "data: [DONE]",
            ]
        )
        # Format as proper SSE lines
        sse_body = (
            f"data: {json.dumps({'choices': [{'delta': {'content': 'Hello '}}]})}\n\n"
            f"data: {json.dumps({'choices': [{'delta': {'content': 'world'}, 'finish_reason': 'stop'}]})}\n\n"
            f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 10, 'completion_tokens': 2}})}\n\n"
            "data: [DONE]\n\n"
        )
        assert stream_lines
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, content=sse_body.encode("utf-8"))
        )
        oai = OpenAICompatibleProvider("openai", "https://api.openai.com/v1", "sk-test-key")
        chunks = []
        async for ch in oai.stream_completion(
            "gpt-4o-mini", [ChatMessageInput(role="user", content="Hi")]
        ):
            chunks.append(ch)
        text = "".join(c.delta for c in chunks)
        assert text == "Hello world"
        assert chunks[-1].done is True
        assert chunks[-1].input_tokens == 10
        assert chunks[-1].output_tokens == 2

