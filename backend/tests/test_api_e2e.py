import json

import httpx
import pytest
import respx
from sqlalchemy import select

from app.core.config import settings
from app.models.entities import LLMModel, ModelProvider


async def _register_user(client, email: str, name: str = "Test User") -> tuple[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "StrongPassword123!", "full_name": name},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["access_token"], data["default_workspace_id"]


@pytest.mark.asyncio
async def test_auth_lifecycle_and_password_reset(client):
    # Unauthenticated request before sign-in is blocked
    unauth = await client.get("/api/v1/conversations")
    assert unauth.status_code == 401

    token, ws_id = await _register_user(client, "alice@example.com", "Alice")
    assert token and ws_id

    me = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "alice@example.com"

    # Logout revokes session & clears cookie
    out = await client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.status_code == 200
    after_logout = await client.get(
        "/api/v1/conversations", headers={"Authorization": f"Bearer {token}"}
    )
    assert after_logout.status_code == 401

    # Password reset flow
    reset_req = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "alice@example.com"},
    )
    assert reset_req.status_code == 200
    reset_token = reset_req.json()["dev_reset_token"]

    confirm = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": reset_token, "new_password": "NewStrongPassword456!"},
    )
    assert confirm.status_code == 200

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "NewStrongPassword456!"},
    )
    assert login_resp.status_code == 200


@pytest.mark.asyncio
async def test_conversation_ownership_and_access_control(client):
    token_a, _ = await _register_user(client, "owner@example.com", "Owner")
    token_b, _ = await _register_user(client, "other@example.com", "Other")

    conv = await client.post(
        "/api/v1/conversations",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"title": "Private Notes"},
    )
    assert conv.status_code == 201
    conv_id = conv.json()["id"]

    # Other user cannot read, update, or delete owner's conversation
    read_other = await client.get(
        f"/api/v1/conversations/{conv_id}",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert read_other.status_code == 404

    del_other = await client.delete(
        f"/api/v1/conversations/{conv_id}",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert del_other.status_code == 404


@pytest.mark.asyncio
async def test_file_upload_and_deletion(client):
    token, ws_id = await _register_user(client, "files@example.com", "File User")
    headers = {"Authorization": f"Bearer {token}"}

    csv_bytes = b"date,revenue\n2026-01-01,1000\n2026-02-01,1500\n"
    up = await client.post(
        "/api/v1/files/upload",
        headers=headers,
        files={"file": ("metrics.csv", csv_bytes, "text/csv")},
        data={"workspace_id": ws_id},
    )
    assert up.status_code == 201, up.text
    file_data = up.json()
    assert file_data["filename"] == "metrics.csv"
    assert file_data["chunk_count"] >= 1
    assert "2026-01-01" in file_data["text_preview"]

    listed = await client.get("/api/v1/files", headers=headers)
    assert len(listed.json()) == 1

    deleted = await client.delete(f"/api/v1/files/{file_data['id']}", headers=headers)
    assert deleted.status_code == 204


@pytest.mark.asyncio
async def test_streaming_chat_escalation_cost_and_analytics(client, db_session, monkeypatch):
    token, ws_id = await _register_user(client, "chat@example.com", "Chat User")
    headers = {"Authorization": f"Bearer {token}"}

    # Enable Ollama (local) and OpenAI (balanced/premium) in DB for end-to-end stream + escalation test
    monkeypatch.setattr(settings, "OLLAMA_ENABLED", True)
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-test-openai-key")

    ollama_p = (
        await db_session.execute(select(ModelProvider).where(ModelProvider.name == "ollama"))
    ).scalar_one()
    openai_p = (
        await db_session.execute(select(ModelProvider).where(ModelProvider.name == "openai"))
    ).scalar_one()
    ollama_p.is_enabled = True
    ollama_p.status = "connected"
    openai_p.is_enabled = True
    openai_p.status = "connected"

    models = (await db_session.execute(select(LLMModel))).scalars().all()
    for m in models:
        if m.provider_id in (ollama_p.id, openai_p.id):
            m.is_available = True
    await db_session.commit()

    # Local Ollama returns an empty/too-short response -> triggers automatic escalation to Balanced OpenAI
    ollama_bad_stream = (
        json.dumps({"message": {"content": "No"}, "done": False}) + "\n"
        + json.dumps({"message": {"content": ""}, "done": True, "prompt_eval_count": 8, "eval_count": 1})
        + "\n"
    )
    openai_good_stream = (
        f"data: {json.dumps({'choices': [{'delta': {'content': 'The extracted release date is 2026-05-01 and status is confirmed.'}}]})}\n\n"
        f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}\n\n"
        f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 25, 'completion_tokens': 14}})}\n\n"
        "data: [DONE]\n\n"
    )

    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(
            return_value=httpx.Response(200, content=ollama_bad_stream.encode("utf-8"))
        )
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, content=openai_good_stream.encode("utf-8"))
        )

        resp = await client.post(
            "/api/v1/chat/stream",
            headers=headers,
            json={
                "workspace_id": ws_id,
                "message": "Extract the date from: Launch is 2026-05-01.",
                "model_preference": "auto",
            },
        )
        assert resp.status_code == 200
        body = resp.text
        assert "event: routing" in body
        assert "event: escalation" in body
        assert "event: done" in body
        assert "2026-05-01" in body

    # Verify conversation & message survived in DB
    convs = await client.get(f"/api/v1/conversations?workspace_id={ws_id}", headers=headers)
    assert len(convs.json()) == 1
    conv_id = convs.json()[0]["id"]

    detail = await client.get(f"/api/v1/conversations/{conv_id}", headers=headers)
    assert len(detail.json()["messages"]) == 2
    assistant_meta = detail.json()["messages"][1]["execution_metadata_json"]
    assert assistant_meta["escalated"] is True
    assert assistant_meta["escalation_count"] == 1
    assert assistant_meta["tier"] == "balanced"

    # Verify analytics reflect real stored execution & cost
    analytics = await client.get(f"/api/v1/analytics/overview?workspace_id={ws_id}", headers=headers)
    assert analytics.status_code == 200
    a_data = analytics.json()
    assert a_data["total_requests"] == 1
    assert a_data["escalation_count"] == 1
    assert a_data["total_tokens"] > 0
    assert a_data["total_cost_usd"] > 0
    assert a_data["always_premium_baseline_cost_usd"] >= a_data["total_cost_usd"]


@pytest.mark.asyncio
async def test_multipart_split_execution_and_benchmark_error_when_unconfigured(client, db_session, monkeypatch):
    token, ws_id = await _register_user(client, "split@example.com", "Split User")
    headers = {"Authorization": f"Bearer {token}"}

    # Before any provider is connected, live benchmark cleanly reports unconfigured error
    bench_fail = await client.post(
        "/api/v1/benchmarks/run",
        headers=headers,
        json={
            "name": "Unconfigured Benchmark",
            "workspace_id": ws_id,
            "prompts": [{"title": "T1", "prompt": "Hello", "category": "general"}],
        },
    )
    assert bench_fail.status_code == 400

    # Connect Ollama + OpenAI and verify multi-part split executes subtasks independently
    monkeypatch.setattr(settings, "OLLAMA_ENABLED", True)
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-test-openai-key")
    ollama_p = (
        await db_session.execute(select(ModelProvider).where(ModelProvider.name == "ollama"))
    ).scalar_one()
    openai_p = (
        await db_session.execute(select(ModelProvider).where(ModelProvider.name == "openai"))
    ).scalar_one()
    ollama_p.is_enabled = True
    ollama_p.status = "connected"
    openai_p.is_enabled = True
    openai_p.status = "connected"
    for m in (await db_session.execute(select(LLMModel))).scalars().all():
        if m.provider_id in (ollama_p.id, openai_p.id):
            m.is_available = True
    await db_session.commit()

    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(
            return_value=httpx.Response(
                200,
                json={
                    "message": {"content": "Important dates: 2026-05-01 and 2026-07-15."},
                    "prompt_eval_count": 20,
                    "eval_count": 12,
                },
            )
        )
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "model": "gpt-4o-mini",
                    "choices": [
                        {
                            "message": {
                                "content": "Summary and strategic recommendation completed cleanly with actionable milestones."
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 35, "completion_tokens": 18},
                },
            )
        )

        resp = await client.post(
            "/api/v1/chat/stream",
            headers=headers,
            json={
                "workspace_id": ws_id,
                "message": "Summarise this report, extract important dates, and recommend a strategy.",
                "model_preference": "auto",
            },
        )
        assert resp.status_code == 200
        assert "event: routing" in resp.text
        assert "event: done" in resp.text

    decisions = await client.get(f"/api/v1/router/decisions?workspace_id={ws_id}", headers=headers)
    assert decisions.status_code == 200
    d_list = decisions.json()
    assert len(d_list) == 1
    assert d_list[0]["was_split"] is True
    assert len(d_list[0]["subtasks"]) == 3
    assert len(d_list[0]["executions"]) == 3

