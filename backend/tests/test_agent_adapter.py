"""Unit and integration tests for GeminiAdapter and model fallback behavior."""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from google.genai import types

from app.agent.adapter import GeminiAdapter, build_function_declarations
from app.core.config import Settings


def test_build_function_declarations_includes_all_tools():
    """Verify all 22 Circuit Builder tools are declared as Gemini FunctionDeclarations."""
    declarations = build_function_declarations()
    assert len(declarations) == 22
    names = {d.name for d in declarations}
    assert "add_component" in names
    assert "remove_component" in names
    assert "modify_component" in names
    assert "run_simulation" in names
    assert "validate_circuit" in names
    assert "list_components" in names


def test_adapter_initialization_defaults_from_settings(monkeypatch):
    """Verify adapter reads gemini_model and gemini_fallback_model from settings."""
    adapter = GeminiAdapter(api_key="test-key-mock")
    assert adapter.model == "gemini-3.8-flash"
    assert adapter.fallback_model == "gemini-3.5-flash-lite"
    assert adapter.timeout_seconds == 60


def test_adapter_custom_models_and_disable_fallback():
    """Verify custom model strings and disabling fallback via None or empty string."""
    adapter1 = GeminiAdapter(
        api_key="test-key-mock",
        model="custom-primary",
        fallback_model="custom-fallback",
    )
    assert adapter1.model == "custom-primary"
    assert adapter1.fallback_model == "custom-fallback"

    adapter2 = GeminiAdapter(
        api_key="test-key-mock",
        model="custom-primary",
        fallback_model="",
    )
    assert adapter2.fallback_model == ""


def test_adapter_missing_api_key_raises_error():
    """Verify error when client accessed with no API key configured."""
    adapter = GeminiAdapter(api_key=None)
    adapter.api_key = None
    with pytest.raises(ValueError, match="GEMINI_API_KEY is not configured"):
        _ = adapter.client


def test_adapter_generate_turn_success():
    """Verify primary model generates content successfully."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()
        mock_response = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Circuit analysis completed.")],
                    )
                )
            ]
        )
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_response)
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Analyze circuit")])]
        resp = await adapter.generate_turn(contents=contents)

        assert resp.text == "Circuit analysis completed."
        mock_client.aio.models.generate_content.assert_called_once()
        call_kwargs = mock_client.aio.models.generate_content.call_args.kwargs
        assert call_kwargs["model"] == "gemini-3.8-flash"
        assert len(call_kwargs["config"].tools[0].function_declarations) == 22

    asyncio.run(_run())


def test_adapter_fallback_on_503_transient_error():
    """Verify fallback to gemini-3.5-flash-lite when primary model returns 503."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_503 = Exception("503 UNAVAILABLE. This model is currently experiencing high demand.")
        setattr(err_503, "code", 503)

        fallback_response = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Fallback succeeded.")],
                    )
                )
            ]
        )

        mock_client.aio.models.generate_content = AsyncMock(
            side_effect=[err_503, fallback_response]
        )
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Hi")])]
        resp = await adapter.generate_turn(contents=contents)

        assert resp.text == "Fallback succeeded."
        assert mock_client.aio.models.generate_content.call_count == 2
        calls = mock_client.aio.models.generate_content.call_args_list
        assert calls[0].kwargs["model"] == "gemini-3.8-flash"
        assert calls[1].kwargs["model"] == "gemini-3.5-flash-lite"

    asyncio.run(_run())


def test_adapter_fallback_on_429_rate_limit():
    """Verify fallback when primary model returns 429 rate limit."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_429 = Exception("429 RESOURCE_EXHAUSTED. Rate limit exceeded.")
        setattr(err_429, "code", 429)

        fallback_response = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Fallback response after 429.")],
                    )
                )
            ]
        )

        mock_client.aio.models.generate_content = AsyncMock(
            side_effect=[err_429, fallback_response]
        )
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test 429")])]
        resp = await adapter.generate_turn(contents=contents)

        assert resp.text == "Fallback response after 429."
        assert mock_client.aio.models.generate_content.call_count == 2
        assert mock_client.aio.models.generate_content.call_args_list[1].kwargs["model"] == "gemini-3.5-flash-lite"

    asyncio.run(_run())


def test_adapter_fallback_on_404_model_not_found():
    """Verify fallback when primary model is reported as 404 / deprecated."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_404 = Exception("404 NOT_FOUND. This model is no longer available.")
        setattr(err_404, "code", 404)

        fallback_response = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Fallback worked after 404.")],
                    )
                )
            ]
        )

        mock_client.aio.models.generate_content = AsyncMock(
            side_effect=[err_404, fallback_response]
        )
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test 404")])]
        resp = await adapter.generate_turn(contents=contents)

        assert resp.text == "Fallback worked after 404."
        assert mock_client.aio.models.generate_content.call_count == 2

    asyncio.run(_run())


def test_adapter_both_primary_and_fallback_fail():
    """Verify exception raised when both primary and fallback fail."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_primary = Exception("503 Primary unavailable")
        setattr(err_primary, "code", 503)
        err_fallback = Exception("503 Fallback unavailable")
        setattr(err_fallback, "code", 503)

        mock_client.aio.models.generate_content = AsyncMock(
            side_effect=[err_primary, err_fallback]
        )
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test dual fail")])]
        with pytest.raises(Exception, match="Fallback unavailable"):
            await adapter.generate_turn(contents=contents)

        assert mock_client.aio.models.generate_content.call_count == 2

    asyncio.run(_run())


def test_adapter_disabled_fallback_raises_immediately():
    """Verify when fallback is disabled, error raises without fallback calls."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="")
        mock_client = MagicMock()

        err_503 = Exception("503 Service unavailable")
        setattr(err_503, "code", 503)

        mock_client.aio.models.generate_content = AsyncMock(side_effect=err_503)
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test no fallback")])]
        with pytest.raises(Exception, match="503 Service unavailable"):
            await adapter.generate_turn(contents=contents)

        assert mock_client.aio.models.generate_content.call_count == 1

    asyncio.run(_run())


def test_adapter_non_transient_error_does_not_attempt_fallback():
    """Verify 401 Unauthorized or 400 Bad Request fails fast without fallback."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_401 = Exception("401 Unauthorized: API key invalid")
        setattr(err_401, "code", 401)

        mock_client.aio.models.generate_content = AsyncMock(side_effect=err_401)
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test 401")])]
        with pytest.raises(Exception, match="401 Unauthorized"):
            await adapter.generate_turn(contents=contents)

        # Must NOT call fallback
        assert mock_client.aio.models.generate_content.call_count == 1

    asyncio.run(_run())


def test_adapter_rejects_invalid_role_tool():
    """Verify that passing role='tool' raises ValueError before making any API call."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash")
        mock_client = MagicMock()
        adapter._client = mock_client

        invalid_contents = [
            types.Content(role="user", parts=[types.Part(text="Hello")]),
            types.Content(role="model", parts=[types.Part(text="Thinking...")]),
            types.Content(role="tool", parts=[types.Part.from_function_response(name="test", response={"result": 1})]),
        ]

        with pytest.raises(ValueError, match="Invalid message role 'tool'"):
            await adapter.generate_turn(contents=invalid_contents)

        # Confirm client was never even invoked
        mock_client.aio.models.generate_content.assert_not_called()

    asyncio.run(_run())


def test_adapter_400_invalid_argument_does_not_attempt_fallback():
    """Verify 400 INVALID_ARGUMENT error raises immediately without attempting fallback."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
        mock_client = MagicMock()

        err_400 = Exception("400 INVALID_ARGUMENT: Role 'tool' is not supported. Please use a valid role: user, model.")
        setattr(err_400, "code", 400)

        mock_client.aio.models.generate_content = AsyncMock(side_effect=err_400)
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Test 400")])]
        with pytest.raises(Exception, match="400 INVALID_ARGUMENT"):
            await adapter.generate_turn(contents=contents)

        # Must NOT call fallback model
        assert mock_client.aio.models.generate_content.call_count == 1

    asyncio.run(_run())


def test_adapter_accepts_valid_function_response_with_user_role():
    """Verify adapter allows types.Content(role='user') containing function_response parts."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.8-flash")
        mock_client = MagicMock()
        mock_resp = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text="Done")]))]
        )
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_resp)
        adapter._client = mock_client

        fn_part = types.Part.from_function_response(name="list_components", response={"result": {"components": []}})
        contents = [
            types.Content(role="user", parts=[types.Part(text="List components")]),
            types.Content(role="model", parts=[types.Part(function_call=types.FunctionCall(name="list_components", args={}))]),
            types.Content(role="user", parts=[fn_part]),
        ]

        resp = await adapter.generate_turn(contents=contents)
        assert resp.text == "Done"
        assert mock_client.aio.models.generate_content.call_count == 1

    asyncio.run(_run())


def test_task_model_session_stickiness_across_turns():
    """Verify primary 429 switches task session to fallback and subsequent turns use fallback directly."""
    async def _run():
        from app.agent.adapter import TaskModelSession

        adapter = GeminiAdapter(
            api_key="mock-key",
            model="gemini-3.8-flash",
            fallback_model="gemini-3.5-flash-lite",
        )
        task_session = TaskModelSession(primary_model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")

        mock_client = MagicMock()
        err_429 = Exception("429 RESOURCE_EXHAUSTED: quota exceeded")
        setattr(err_429, "code", 429)

        fallback_resp = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text="Turn 1 OK")]))]
        )
        turn_2_resp = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text="Turn 2 OK")]))]
        )

        # Turn 1: Primary fails with 429, fallback succeeds
        mock_client.aio.models.generate_content = AsyncMock(side_effect=[err_429, fallback_resp, turn_2_resp])
        adapter._client = mock_client

        contents = [types.Content(role="user", parts=[types.Part(text="Turn 1")])]
        resp_1 = await adapter.generate_turn(contents=contents, task_session=task_session)
        assert resp_1.text == "Turn 1 OK"
        assert task_session.active_model == "gemini-3.5-flash-lite"
        assert task_session.has_fallen_back is True

        # Turn 2: Must call fallback directly without calling primary!
        contents_2 = [
            types.Content(role="user", parts=[types.Part(text="Turn 1")]),
            types.Content(role="model", parts=[types.Part(text="Turn 1 OK")]),
            types.Content(role="user", parts=[types.Part(text="Turn 2")]),
        ]
        resp_2 = await adapter.generate_turn(contents=contents_2, task_session=task_session)
        assert resp_2.text == "Turn 2 OK"

        # Check all calls made to generate_content
        calls = mock_client.aio.models.generate_content.call_args_list
        assert len(calls) == 3
        # Call 1: primary (failed)
        assert calls[0].kwargs["model"] == "gemini-3.8-flash"
        # Call 2: fallback (succeeded)
        assert calls[1].kwargs["model"] == "gemini-3.5-flash-lite"
        # Call 3: directly fallback! (primary was NOT called)
        assert calls[2].kwargs["model"] == "gemini-3.5-flash-lite"

    asyncio.run(_run())


def test_task_model_session_concurrent_isolation():
    """Verify model fallback in task A does not leak to concurrent task B."""
    from app.agent.adapter import TaskModelSession

    session_a = TaskModelSession(primary_model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")
    session_b = TaskModelSession(primary_model="gemini-3.8-flash", fallback_model="gemini-3.5-flash-lite")

    session_a.switch_to_fallback()
    assert session_a.active_model == "gemini-3.5-flash-lite"
    assert session_a.has_fallen_back is True

    # Task B remains on primary model
    assert session_b.active_model == "gemini-3.8-flash"
    assert session_b.has_fallen_back is False


def test_adapter_bounded_retry_on_503():
    """Verify adapter retries bounded once on transient 503 error."""
    async def _run():
        adapter = GeminiAdapter(api_key="mock-key", model="gemini-3.5-flash-lite", fallback_model=None, max_transient_retries=1)
        mock_client = MagicMock()

        err_503 = Exception("503 UNAVAILABLE: high demand")
        setattr(err_503, "code", 503)

        success_resp = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text="Recovered after retry")]))]
        )

        mock_client.aio.models.generate_content = AsyncMock(side_effect=[err_503, success_resp])
        adapter._client = mock_client

        with patch("asyncio.sleep", new_callable=AsyncMock) as mock_sleep:
            contents = [types.Content(role="user", parts=[types.Part(text="Test 503 retry")])]
            resp = await adapter.generate_turn(contents=contents)
            assert resp.text == "Recovered after retry"
            mock_sleep.assert_called_once_with(1.5)
            assert mock_client.aio.models.generate_content.call_count == 2

    asyncio.run(_run())


def test_classify_gemini_error_distinguishes_reasons_and_retryability():
    """Verify classify_gemini_error correctly maps errors without leaking raw text."""
    from app.agent.adapter import classify_gemini_error

    # 429 Quota
    err_429 = Exception("429 RESOURCE_EXHAUSTED: Daily limit reached for gemini-3.8-flash")
    setattr(err_429, "code", 429)
    res_429 = classify_gemini_error(err_429)
    assert res_429["error_code"] == "AI_QUOTA_EXCEEDED"
    assert res_429["is_retryable"] is False
    assert "quota" in res_429["user_message"].lower()

    # 503 Service Unavailable / High demand
    err_503 = Exception("503 UNAVAILABLE: This model is currently experiencing high demand.")
    setattr(err_503, "code", 503)
    res_503 = classify_gemini_error(err_503)
    assert res_503["error_code"] == "AI_SERVICE_UNAVAILABLE"
    assert res_503["is_retryable"] is True
    assert "high demand" in res_503["user_message"].lower()
    assert "retry" in res_503["user_message"].lower()

    # 400 Bad Request / Invalid Argument
    err_400 = Exception("400 INVALID_ARGUMENT: Role 'tool' is not supported.")
    setattr(err_400, "code", 400)
    res_400 = classify_gemini_error(err_400)
    assert res_400["error_code"] == "AI_REQUEST_INVALID"
    assert res_400["is_retryable"] is False


