"""Gemini model adapter for Circuit Builder AI Agent using google-genai SDK."""

import asyncio
import logging
from typing import Any, Dict, List, Optional
from google import genai
from google.genai import types

from app.core.config import get_settings
from app.agent.prompts import AGENT_SYSTEM_PROMPT
from app.agent.tools import TOOL_DEFINITIONS

logger = logging.getLogger(__name__)


def build_function_declarations() -> List[types.FunctionDeclaration]:
    """Build FunctionDeclaration list from tool definitions for Gemini."""
    declarations = []
    for name, (input_model, handler) in TOOL_DEFINITIONS.items():
        doc = handler.__doc__ or f"Execute {name}"
        desc = doc.strip().split("\n")[0]
        schema = input_model.model_json_schema() if input_model else {"type": "object", "properties": {}}
        
        fd = types.FunctionDeclaration(
            name=name,
            description=desc,
            parameters_json_schema=schema,
        )
        declarations.append(fd)
    return declarations


class TaskModelSession:
    """Tracks active model selection scoped to an individual task/session.
    
    Prevents cross-task or cross-user state leaks while maintaining model stickiness
    when a primary model encounters persistent quota exhaustion or unavailability.
    """

    def __init__(self, primary_model: str, fallback_model: Optional[str] = None):
        self.primary_model = str(primary_model) if primary_model is not None else ""
        self.fallback_model = str(fallback_model) if fallback_model is not None else None
        self.active_model = self.primary_model
        self.has_fallen_back = False

    def switch_to_fallback(self) -> None:
        """Switch this task's active model to the configured fallback target."""
        target = (self.fallback_model or "").strip()
        if target and target != self.active_model:
            logger.info(
                "TaskModelSession: Switching task-scoped active model from %s to fallback %s.",
                self.active_model,
                target,
            )
            self.active_model = target
            self.has_fallen_back = True


def classify_gemini_error(err: Exception) -> Dict[str, Any]:
    """Classify a Gemini API error into a safe, user-friendly message without leaking raw details.

    Returns a dict with:
        - user_message: Human-readable explanation.
        - error_code: Standardized error code string.
        - is_retryable: Whether the user can safely retry or resume.
        - reason: "unavailable" | "quota" | "timeout" | "client_error" | "general"
    """
    err_str = str(err).lower()
    status_code = getattr(err, "code", None) or getattr(err, "status_code", None)

    # 1. 429 Quota Exceeded / Resource Exhausted
    if status_code == 429 or any(t in err_str for t in ("429", "resource_exhausted", "quota")):
        return {
            "user_message": "AI model quota has been reached. Please try again later or check your Gemini plan.",
            "error_code": "AI_QUOTA_EXCEEDED",
            "is_retryable": False,
            "reason": "quota",
        }

    # 2. 503 / 504 / Service Unavailable / High Demand
    if status_code in (502, 503, 504) or any(
        t in err_str for t in ("503", "502", "504", "unavailable", "high demand", "overloaded")
    ):
        return {
            "user_message": "The AI service is temporarily experiencing high demand. Please click Retry to resume your task.",
            "error_code": "AI_SERVICE_UNAVAILABLE",
            "is_retryable": True,
            "reason": "unavailable",
        }

    # 3. Timeout
    if isinstance(err, (asyncio.TimeoutError, TimeoutError)) or "timeout" in err_str or "timed out" in err_str:
        return {
            "user_message": "The AI request timed out. Please click Retry to resume your task.",
            "error_code": "AI_TIMEOUT",
            "is_retryable": True,
            "reason": "timeout",
        }

    # 4. Client / Validation / Auth Error
    if status_code in (400, 401, 403, 422) or any(
        t in err_str
        for t in (
            "invalid_argument",
            "unauthorized",
            "permission_denied",
            "api_key",
            "invalid role",
            "bad request",
            "bad_request",
        )
    ):
        return {
            "user_message": "An unexpected request formatting error occurred with the AI service. Please try starting a new task.",
            "error_code": "AI_REQUEST_INVALID",
            "is_retryable": False,
            "reason": "client_error",
        }

    # 5. Generic Fallback
    return {
        "user_message": "The AI service encountered a temporary error. Please click Retry to resume your task.",
        "error_code": "AI_GENERATION_FAILED",
        "is_retryable": True,
        "reason": "general",
    }


class GeminiAdapter:
    """Adapter for interacting with Google Gemini models via google-genai SDK."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        fallback_model: Optional[str] = None,
        timeout_seconds: Optional[int] = None,
        max_transient_retries: int = 0,
        retry_delay_seconds: float = 1.5,
    ):
        settings = get_settings()
        self.api_key = api_key or settings.gemini_api_key
        self.model = model or settings.gemini_model
        self.fallback_model = (
            fallback_model if fallback_model is not None else settings.gemini_fallback_model
        )
        self.timeout_seconds = timeout_seconds or settings.agent_step_timeout_seconds
        self.max_transient_retries = max_transient_retries
        self.retry_delay_seconds = retry_delay_seconds
        
        self._client: Optional[genai.Client] = None
        self._tools: Optional[types.Tool] = None

    @property
    def client(self) -> genai.Client:
        if self._client is None:
            if not self.api_key:
                raise ValueError("GEMINI_API_KEY is not configured.")
            http_options = types.HttpOptions(
                retry_options=types.HttpRetryOptions(
                    attempts=2,
                    http_status_codes=[503, 504],
                )
            )
            self._client = genai.Client(api_key=self.api_key, http_options=http_options)
        return self._client

    @property
    def tools(self) -> types.Tool:
        if self._tools is None:
            declarations = build_function_declarations()
            self._tools = types.Tool(function_declarations=declarations)
        return self._tools

    def _is_fallback_eligible(self, err: Exception) -> bool:
        """Determine whether an error is transient or eligible for fallback model."""
        if isinstance(err, (asyncio.TimeoutError, TimeoutError)):
            return True

        # Check status code if available
        status_code = getattr(err, "code", None) or getattr(err, "status_code", None)
        if status_code in (400, 401, 403, 422):
            return False
        if status_code in (429, 500, 502, 503, 504):
            return True

        err_lower = str(err).lower()

        # Fail fast on client/validation/auth errors (must not trigger fallback)
        if any(term in err_lower for term in (
            "400", "invalid_argument", "bad request", "bad_request", "invalid role",
            "unauthorized", "401", "api_key_invalid", "permission_denied", "403", "422"
        )):
            return False

        # Check string representation for known transient/availability patterns
        if any(term in err_lower for term in (
            "429", "503", "500", "502", "504",
            "unavailable", "high demand", "rate limit",
            "resource_exhausted", "quota", "overloaded",
            "timed out", "timeout", "not_found", "404", "no longer available",
        )):
            return True

        # Default: allow fallback attempt for other unclassified network/API errors
        return True

    def _is_transient_503_504(self, err: Exception) -> bool:
        """Check if error is specifically a transient 502/503/504 server overload."""
        status_code = getattr(err, "code", None) or getattr(err, "status_code", None)
        if status_code in (502, 503, 504):
            return True
        err_lower = str(err).lower()
        return any(term in err_lower for term in ("503", "502", "504", "unavailable", "high demand", "overloaded"))

    async def _generate_with_bounded_retry(
        self,
        target_model: str,
        contents: List[types.Content],
        config: types.GenerateContentConfig,
        allow_retry: bool = True,
    ) -> types.GenerateContentResponse:
        """Execute a model call, retrying once after a short backoff if a transient 503/504 occurs."""
        try:
            return await asyncio.wait_for(
                self.client.aio.models.generate_content(
                    model=target_model,
                    contents=contents,
                    config=config,
                ),
                timeout=float(self.timeout_seconds),
            )
        except Exception as first_err:
            if (
                not allow_retry
                or self.max_transient_retries <= 0
                or not self._is_fallback_eligible(first_err)
                or not self._is_transient_503_504(first_err)
            ):
                raise first_err

            logger.warning(
                "Transient server error on model %s (%s). Performing bounded retry in %.1fs...",
                target_model,
                first_err,
                self.retry_delay_seconds,
            )
            await asyncio.sleep(self.retry_delay_seconds)
            return await asyncio.wait_for(
                self.client.aio.models.generate_content(
                    model=target_model,
                    contents=contents,
                    config=config,
                ),
                timeout=float(self.timeout_seconds),
            )

    async def generate_turn(
        self,
        contents: List[types.Content],
        system_instruction: str = AGENT_SYSTEM_PROMPT,
        temperature: float = 0.2,
        max_output_tokens: int = 2048,
        task_session: Optional[TaskModelSession] = None,
    ) -> types.GenerateContentResponse:
        """Execute a single model generation turn with tools, timeout, bounded retry, and fallback.
        
        Args:
            contents: Full conversation message history conforming to Google Gemini roles ('user'/'model').
            system_instruction: System prompt for agent behavior.
            temperature: Sampling temperature.
            max_output_tokens: Token generation budget.
            task_session: Optional task-scoped model tracking instance ensuring sticky fallback
                          across turns for a given task without leaking state globally.
        """
        # Validate that all conversation contents conform to Google Gemini API roles
        for idx, item in enumerate(contents):
            role = getattr(item, "role", None)
            if role not in ("user", "model"):
                raise ValueError(
                    f"Invalid message role '{role}' at contents[{idx}]. "
                    f"Google Gemini requires role to be 'user' or 'model'. "
                    f"Function responses must be sent with role='user'."
                )

        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            tools=[self.tools],
            temperature=temperature,
            max_output_tokens=max_output_tokens,
        )

        active_target = task_session.active_model if task_session else self.model
        fallback_target = (
            (task_session.fallback_model if task_session else self.fallback_model) or ""
        ).strip()
        has_distinct_fallback = bool(fallback_target and fallback_target != active_target)

        try:
            return await self._generate_with_bounded_retry(
                target_model=active_target,
                contents=contents,
                config=config,
                allow_retry=not has_distinct_fallback,
            )
        except Exception as e:
            if not self._is_fallback_eligible(e):
                logger.error(
                    "Gemini active model (%s) failed with non-transient error (%s): %s. Raising without fallback.",
                    active_target,
                    type(e).__name__,
                    e,
                )
                raise e

            if has_distinct_fallback:
                logger.warning(
                    "Gemini active model (%s) failed: %s. Attempting fallback to %s.",
                    active_target,
                    e,
                    fallback_target,
                )
                try:
                    resp = await self._generate_with_bounded_retry(
                        target_model=fallback_target,
                        contents=contents,
                        config=config,
                        allow_retry=True,
                    )
                    # Switch task-scoped active model so subsequent turns do not repeat the failing call
                    if task_session:
                        task_session.switch_to_fallback()
                    return resp
                except Exception as fallback_err:
                    logger.error(
                        "Gemini fallback model (%s) also failed: %s",
                        fallback_target,
                        fallback_err,
                    )
                    raise fallback_err
            raise e

