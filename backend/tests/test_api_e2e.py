import json

import httpx
import pytest
import respx
from sqlalchemy import select

from app.core.config import settings
from app.models.entities import AuditLog, LLMModel, ModelProvider, RoutingRule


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
    new_token = login_resp.json()["access_token"]

    # Authenticated password change & workspace rename
    pw_change = await client.post(
        "/api/v1/users/me/password",
        headers={"Authorization": f"Bearer {new_token}"},
        json={
            "current_password": "NewStrongPassword456!",
            "new_password": "EvenStrongerPassword789!",
        },
    )
    assert pw_change.status_code == 200

    ws_rename = await client.patch(
        f"/api/v1/workspaces/{ws_id}",
        headers={"Authorization": f"Bearer {new_token}"},
        json={"name": "Alice Research Lab"},
    )
    assert ws_rename.status_code == 200
    assert ws_rename.json()["name"] == "Alice Research Lab"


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


async def _connect_ollama_and_openai(db_session, monkeypatch):
    db_session.expire_all()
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
    return ollama_p, openai_p


@pytest.mark.asyncio
async def test_local_success_fallback_manual_override_and_invalid_provider(client, db_session, monkeypatch):
    token, ws_id = await _register_user(client, "scenarios@example.com", "Scenario User")
    headers = {"Authorization": f"Bearer {token}"}

    # Scenario 12: No providers available -> helpful error message
    no_prov = await client.post(
        "/api/v1/chat/stream",
        headers=headers,
        json={"workspace_id": ws_id, "message": "Hello"},
    )
    assert no_prov.status_code == 200
    assert "No LLM providers are currently connected" in no_prov.text

    # Scenario 12b: Invalid API key returns unavailable status cleanly
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-invalid")
    openai_p = (
        await db_session.execute(select(ModelProvider).where(ModelProvider.name == "openai"))
    ).scalar_one()
    with respx.mock(assert_all_called=False) as mock:
        mock.get("https://api.openai.com/v1/models").mock(
            return_value=httpx.Response(401, json={"error": {"message": "Incorrect API key"}})
        )
        test_res = await client.post(f"/api/v1/providers/{openai_p.id}/test", headers=headers)
        assert test_res.status_code == 200
        assert test_res.json()["health"]["status"] == "unavailable"
        assert "401" in test_res.json()["health"]["error"]

    # Runtime credentials endpoint stores key server-side only and updates status
    with respx.mock(assert_all_called=False) as mock:
        mock.get("https://api.openai.com/v1/models").mock(
            return_value=httpx.Response(200, json={"data": [{"id": "gpt-4o-mini"}, {"id": "gpt-4o"}]})
        )
        cred_res = await client.post(
            f"/api/v1/providers/{openai_p.id}/credentials",
            headers=headers,
            json={"api_key": "sk-runtime-secret-never-returned"},
        )
        assert cred_res.status_code == 200
        assert cred_res.json()["health"]["status"] == "connected"
        assert "sk-runtime-secret" not in cred_res.text

        # Disabling provider marks it disabled and models unavailable
        dis_res = await client.patch(
            f"/api/v1/providers/{openai_p.id}",
            headers=headers,
            json={"is_enabled": False},
        )
        assert dis_res.status_code == 200
        assert dis_res.json()["status"] == "disabled"

    await _connect_ollama_and_openai(db_session, monkeypatch)

    # Scenario 5: Local model succeeds without escalation ($0 cost)
    local_ok = (
        json.dumps({"message": {"content": "The extracted launch date is 2026-08-10 and all checks look valid."}, "done": False})
        + "\n"
        + json.dumps({"message": {"content": ""}, "done": True, "prompt_eval_count": 14, "eval_count": 12})
        + "\n"
    )
    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(
            return_value=httpx.Response(200, content=local_ok.encode("utf-8"))
        )
        r_local = await client.post(
            "/api/v1/chat/stream",
            headers=headers,
            json={"workspace_id": ws_id, "message": "Extract the date: Launch is 2026-08-10."},
        )
        assert r_local.status_code == 200
        assert '"tier": "local"' in r_local.text
        assert '"escalated": false' in r_local.text
        assert '"validation_status": "passed"' in r_local.text

    # Scenario 6: Local model failure (HTTP 500) triggers automatic fallback to Balanced cloud model
    fallback_stream = (
        f"data: {json.dumps({'choices': [{'delta': {'content': 'Recovered via balanced cloud fallback: 2026-08-10.'}}]})}\n\n"
        f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}\n\n"
        f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 16, 'completion_tokens': 10}})}\n\n"
        "data: [DONE]\n\n"
    )
    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(return_value=httpx.Response(500, text="Ollama crash"))
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, content=fallback_stream.encode("utf-8"))
        )
        r_fb = await client.post(
            "/api/v1/chat/stream",
            headers=headers,
            json={"workspace_id": ws_id, "message": "Extract the date: Launch is 2026-08-10."},
        )
        assert r_fb.status_code == 200
        assert "event: escalation" in r_fb.text
        assert "Recovered via balanced cloud fallback" in r_fb.text

    # Scenario 7: User manually overrides to premium; override is logged in AuditLog and policy stays untouched
    premium_stream = (
        f"data: {json.dumps({'choices': [{'delta': {'content': 'Manual premium override response confirmed.'}}]})}\n\n"
        f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}\n\n"
        f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 10, 'completion_tokens': 8}})}\n\n"
        "data: [DONE]\n\n"
    )
    with respx.mock(assert_all_called=False) as mock:
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, content=premium_stream.encode("utf-8"))
        )
        r_ov = await client.post(
            "/api/v1/chat/stream",
            headers=headers,
            json={
                "workspace_id": ws_id,
                "message": "Extract the date: Launch is 2026-08-10.",
                "model_preference": "premium",
            },
        )
        assert r_ov.status_code == 200
        assert '"override_used": true' in r_ov.text
        assert '"tier": "premium"' in r_ov.text

    audits = (
        await db_session.execute(
            select(AuditLog).where(AuditLog.action == "routing.manual_override")
        )
    ).scalars().all()
    assert len(audits) == 1

    rule = (
        await db_session.execute(select(RoutingRule).where(RoutingRule.workspace_id == ws_id))
    ).scalar_one()
    assert rule.force_tier is None  # Automatic policy was NOT mutated


@pytest.mark.asyncio
async def test_live_benchmark_comparison_e2e(client, db_session, monkeypatch):
    token, ws_id = await _register_user(client, "bench@example.com", "Bench User")
    headers = {"Authorization": f"Bearer {token}"}
    await _connect_ollama_and_openai(db_session, monkeypatch)

    with respx.mock(assert_all_called=False) as mock:
        mock.post("http://localhost:11434/api/chat").mock(
            return_value=httpx.Response(
                200,
                json={
                    "message": {"content": "Release date is 2026-04-12 and v2.2 is 2026-06-01."},
                    "prompt_eval_count": 20,
                    "eval_count": 15,
                },
            )
        )
        mock.post("https://api.openai.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "model": "gpt-4o",
                    "choices": [
                        {
                            "message": {
                                "content": "Release date is 2026-04-12 and v2.2 is 2026-06-01."
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 20, "completion_tokens": 15},
                },
            )
        )
        bench = await client.post(
            "/api/v1/benchmarks/run",
            headers=headers,
            json={
                "name": "Local vs Premium Extraction",
                "workspace_id": ws_id,
                "prompts": [
                    {
                        "title": "Date Extraction",
                        "category": "extraction",
                        "prompt": "Extract dates from 2026-04-12 and 2026-06-01.",
                        "expected_substrings": ["2026-04-12", "2026-06-01"],
                    }
                ],
            },
        )
        assert bench.status_code == 201, bench.text
        summary = bench.json()["summary_json"]
        assert summary["routed_total_cost_usd"] == 0.0
        assert summary["baseline_total_cost_usd"] > 0.0
        assert summary["cost_savings_pct"] == 100.0
        assert summary["avg_routed_quality_score"] == 1.0

