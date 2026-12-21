"""Primary (Gemini) + automatic fallback (NVIDIA NIM Nemotron) LLM adapter.

Implements browser-use's BaseChatModel protocol with a shared self-healing
circuit breaker:
- Always uses the primary model (Gemini 3.5 Flash Lite) when available.
- On quota exhaustion, rate limits (429 / RESOURCE_EXHAUSTED), or transient
  outages, immediately fails over to the backup model (NVIDIA Nemotron) for a
  short cooldown window without failing the user's request.
- As soon as the cooldown elapses, automatically probes the primary model
  again and switches right back to Gemini when it recovers.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from typing import Any, List, Optional, Type, TypeVar

from browser_use.llm.base import BaseChatModel
from browser_use.llm.exceptions import ModelProviderError, ModelRateLimitError
from browser_use.llm.messages import (
    AssistantMessage,
    BaseMessage,
    ContentPartImageParam,
    ContentPartTextParam,
    SystemMessage,
    UserMessage,
)
from browser_use.llm.views import ChatInvokeCompletion, ChatInvokeUsage
from langchain_core.messages import (
    AIMessage as LCAIMessage,
    BaseMessage as LCBaseMessage,
    HumanMessage as LCHumanMessage,
    SystemMessage as LCSystemMessage,
)
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

_CODE_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)
_THINK_TAG_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_RETRY_AFTER_RE = re.compile(r"retry(?:\s+after|\s+in)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*s", re.IGNORECASE)

# Shared module-level circuit breaker so ALL services (router, chat, browser-use)
# switch cleanly from Gemini -> Nemotron on quota exhaustion and back automatically.
_primary_cooldown_until: float = 0.0
_active_provider_label: str = "primary"


def is_quota_or_unavailable_error(exc: Exception) -> bool:
    """Detect quota exhaustion, rate limits (429), billing limits, or transient provider outages."""
    msg = str(exc).lower()
    ename = type(exc).__name__.lower()
    if "ratelimit" in ename or "resourceexhausted" in ename:
        return True
    tokens = (
        "429",
        "resource_exhausted",
        "quota",
        "rate limit",
        "rate_limit",
        "too many requests",
        "exceeded your current quota",
        "billing",
        "503",
        "502",
        "504",
        "overloaded",
        "temporarily unavailable",
        "service unavailable",
        "high demand",
        "degraded",
    )
    return any(tok in msg for tok in tokens)


def _extract_retry_seconds(exc: Exception, default_cooldown: float) -> float:
    match = _RETRY_AFTER_RE.search(str(exc))
    if match:
        try:
            secs = float(match.group(1))
            if 5.0 <= secs <= 600.0:
                return secs
        except ValueError:
            pass
    return max(15.0, float(default_cooldown))


def should_use_fallback(has_fallback: bool) -> bool:
    if not has_fallback:
        return False
    return time.monotonic() < _primary_cooldown_until


def mark_primary_exhausted(exc: Exception, cooldown_seconds: float = 60.0, *, fallback_model: str = "") -> float:
    global _primary_cooldown_until, _active_provider_label
    wait_s = _extract_retry_seconds(exc, cooldown_seconds)
    _primary_cooldown_until = time.monotonic() + wait_s
    _active_provider_label = "fallback"
    logger.warning(
        "Primary LLM exhausted/unavailable (%s). Switching to fallback %s for %.0fs.",
        str(exc)[:180],
        fallback_model or "backup",
        wait_s,
    )
    return wait_s


def mark_primary_recovered(primary_model: str = "") -> None:
    global _primary_cooldown_until, _active_provider_label
    if _active_provider_label == "fallback":
        logger.info("Primary LLM (%s) is available again. Switching back from fallback.", primary_model or "primary")
    _primary_cooldown_until = 0.0
    _active_provider_label = "primary"


def get_llm_circuit_state() -> dict[str, Any]:
    remaining = max(0.0, _primary_cooldown_until - time.monotonic())
    return {
        "active": "fallback" if remaining > 0 else "primary",
        "cooldown_remaining_seconds": round(remaining, 1),
    }


async def invoke_langchain_with_fallback(
    *,
    settings: Any,
    messages: Any,
    temperature: float = 0.3,
    timeout: Optional[float] = None,
) -> Any:
    """Invoke a LangChain ChatOpenAI call on Primary (Gemini), failing over to Fallback (Nemotron)."""
    has_fallback = bool(getattr(settings, "fallback_configured", False))
    cooldown = float(getattr(settings, "fallback_cooldown_seconds", 60.0))
    primary_timeout = float(timeout or min(35.0, float(settings.llm_timeout_seconds)))
    fallback_timeout = max(40.0, float(timeout or settings.llm_timeout_seconds))

    def _build_primary() -> ChatOpenAI:
        return ChatOpenAI(
            model=settings.nvidia_model,
            api_key=settings.nvidia_api_key,
            base_url=settings.nvidia_base_url,
            temperature=temperature,
            timeout=primary_timeout,
            max_retries=0 if has_fallback else 1,
        )

    def _build_fallback() -> ChatOpenAI:
        return ChatOpenAI(
            model=settings.fallback_model,
            api_key=settings.fallback_api_key,
            base_url=settings.fallback_base_url,
            temperature=temperature,
            timeout=fallback_timeout,
            max_retries=1,
        )

    if should_use_fallback(has_fallback):
        return await asyncio.wait_for(_build_fallback().ainvoke(messages), timeout=fallback_timeout + 5.0)

    try:
        resp = await asyncio.wait_for(_build_primary().ainvoke(messages), timeout=primary_timeout + 5.0)
        mark_primary_recovered(settings.nvidia_model)
        return resp
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        if has_fallback and is_quota_or_unavailable_error(exc):
            mark_primary_exhausted(exc, cooldown, fallback_model=settings.fallback_model)
            return await asyncio.wait_for(_build_fallback().ainvoke(messages), timeout=fallback_timeout + 5.0)
        raise


def _extract_json_object(text: str) -> str:
    """Extract the first valid JSON object string from raw LLM text."""
    cleaned = _THINK_TAG_RE.sub("", text).strip()
    stripped = cleaned
    if stripped.startswith("{") and stripped.endswith("}"):
        return stripped

    fence = _CODE_FENCE_RE.search(stripped)
    if fence:
        candidate = fence.group(1).strip()
        if candidate.startswith("{"):
            return candidate

    start = stripped.find("{")
    if start == -1:
        return stripped
    depth = 0
    in_str = False
    escape = False
    for idx in range(start, len(stripped)):
        ch = stripped[idx]
        if in_str:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return stripped[start : idx + 1]
    return stripped[start:]


def _convert_content(content: Any, *, allow_images: bool) -> Any:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: List[Any] = []
        for part in content:
            if isinstance(part, ContentPartTextParam):
                parts.append({"type": "text", "text": part.text})
            elif isinstance(part, ContentPartImageParam):
                if allow_images:
                    parts.append(
                        {
                            "type": "image_url",
                            "image_url": {"url": part.image_url.url},
                        }
                    )
            elif isinstance(part, dict):
                if part.get("type") == "image_url" and not allow_images:
                    continue
                parts.append(part)
            elif hasattr(part, "text"):
                parts.append({"type": "text", "text": str(part.text)})
        if not parts:
            return ""
        if len(parts) == 1 and parts[0].get("type") == "text":
            return parts[0]["text"]
        return parts
    return str(content or "")


def _convert_messages(messages: List[BaseMessage], *, allow_images: bool) -> List[LCBaseMessage]:
    converted: List[LCBaseMessage] = []
    for msg in messages:
        content = _convert_content(getattr(msg, "content", ""), allow_images=allow_images)
        if isinstance(msg, SystemMessage):
            converted.append(LCSystemMessage(content=content))
        elif isinstance(msg, AssistantMessage):
            converted.append(LCAIMessage(content=content if isinstance(content, str) else json.dumps(content)))
        elif isinstance(msg, UserMessage):
            converted.append(LCHumanMessage(content=content))
        else:
            role = getattr(msg, "role", "user")
            if role == "system":
                converted.append(LCSystemMessage(content=str(content)))
            elif role == "assistant":
                converted.append(LCAIMessage(content=str(content)))
            else:
                converted.append(LCHumanMessage(content=content))
    return converted


def _extract_usage(response: Any) -> Optional[ChatInvokeUsage]:
    meta = getattr(response, "usage_metadata", None)
    if isinstance(meta, dict):
        prompt_tokens = int(meta.get("input_tokens") or 0)
        completion_tokens = int(meta.get("output_tokens") or 0)
        total_tokens = int(meta.get("total_tokens") or (prompt_tokens + completion_tokens))
        return ChatInvokeUsage(
            prompt_tokens=prompt_tokens,
            prompt_cached_tokens=None,
            prompt_cache_creation_tokens=None,
            prompt_image_tokens=None,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
        )
    return None


def _response_text(response: Any) -> str:
    content = getattr(response, "content", "")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        texts = []
        for item in content:
            if isinstance(item, str):
                texts.append(item)
            elif isinstance(item, dict) and item.get("type") == "text":
                texts.append(str(item.get("text", "")))
        return "\n".join(texts)
    return str(content or "")


class NvidiaNIMChatModel:
    """Fast browser-use BaseChatModel adapter with automatic Primary -> Fallback failover."""

    _verified_api_keys: bool = True

    def __init__(
        self,
        *,
        model: str,
        api_key: str,
        base_url: str,
        temperature: float = 0.2,
        timeout: float = 45.0,
        max_retries: int = 2,
        use_vision: bool = False,
        fallback_model: str = "",
        fallback_api_key: str = "",
        fallback_base_url: str = "https://integrate.api.nvidia.com/v1",
        fallback_cooldown_seconds: float = 60.0,
    ) -> None:
        self.model = model
        self.base_url = base_url
        self.use_vision = use_vision
        self.max_retries = max_retries
        self.timeout = timeout
        self.fallback_model = fallback_model.strip()
        self.fallback_cooldown_seconds = float(fallback_cooldown_seconds)
        self._has_fallback = bool(self.fallback_model and fallback_api_key.strip())

        self._client = ChatOpenAI(
            model=model,
            api_key=api_key,
            base_url=base_url,
            temperature=temperature,
            timeout=timeout,
            max_retries=0,
        )
        self._fallback_client: Optional[ChatOpenAI] = (
            ChatOpenAI(
                model=self.fallback_model,
                api_key=fallback_api_key.strip(),
                base_url=fallback_base_url.strip(),
                temperature=temperature,
                timeout=max(timeout, 55.0),
                max_retries=0,
            )
            if self._has_fallback
            else None
        )

    @property
    def provider(self) -> str:
        return "nvidia-nim"

    @property
    def name(self) -> str:
        return self.fallback_model if should_use_fallback(self._has_fallback) else self.model

    @property
    def model_name(self) -> str:
        return self.name

    @classmethod
    def __get_pydantic_core_schema__(cls, source_type: Any, handler: Any) -> Any:
        from pydantic_core import core_schema

        return core_schema.any_schema()

    def _is_rate_limit(self, exc: Exception) -> bool:
        return is_quota_or_unavailable_error(exc)

    def _is_retryable(self, exc: Exception) -> bool:
        if self._is_rate_limit(exc):
            return True
        msg = str(exc).lower()
        return any(token in msg for token in ("timeout", "timed out", "connection reset"))

    async def _invoke_single(self, client: ChatOpenAI, model_label: str, lc_messages: List[LCBaseMessage], *, retries: int, timeout_s: float) -> Any:
        last_exc: Optional[Exception] = None
        for attempt in range(retries + 1):
            try:
                return await asyncio.wait_for(client.ainvoke(lc_messages), timeout=timeout_s + 8.0)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                last_exc = exc
                if attempt >= retries or not self._is_retryable(exc):
                    break
                delay = min(1.5 * (attempt + 1), 6.0)
                logger.warning(
                    "LLM %s request failed (attempt %d/%d): %s. Retrying in %.1fs...",
                    model_label,
                    attempt + 1,
                    retries + 1,
                    str(exc)[:180],
                    delay,
                )
                await asyncio.sleep(delay)
        assert last_exc is not None
        raise last_exc

    async def _invoke_with_retry(self, lc_messages: List[LCBaseMessage], *, json_mode: bool = False) -> Any:
        primary_runnable = self._client.bind(response_format={"type": "json_object"}) if json_mode else self._client
        fallback_runnable = (
            self._fallback_client.bind(response_format={"type": "json_object"})
            if (json_mode and self._fallback_client is not None)
            else self._fallback_client
        )

        # If Gemini is currently in cooldown, go straight to Nemotron backup (zero wasted latency)
        if should_use_fallback(self._has_fallback) and fallback_runnable is not None:
            try:
                return await self._invoke_single(
                    fallback_runnable,
                    self.fallback_model,
                    lc_messages,
                    retries=1,
                    timeout_s=max(self.timeout, 55.0),
                )
            except asyncio.CancelledError:
                raise
            except Exception as fb_exc:
                raise ModelProviderError(
                    message=f"Error en respaldo ({self.fallback_model}): {fb_exc}",
                    model=self.fallback_model,
                ) from fb_exc

        # Try Primary (Gemini) FIRST — fail over quickly on quota/429 without stalling
        primary_retries = 0 if self._has_fallback else self.max_retries
        try:
            resp = await self._invoke_single(
                primary_runnable,
                self.model,
                lc_messages,
                retries=primary_retries,
                timeout_s=self.timeout,
            )
            mark_primary_recovered(self.model)
            return resp
        except asyncio.CancelledError:
            raise
        except Exception as primary_exc:
            if (
                self._has_fallback
                and fallback_runnable is not None
                and (is_quota_or_unavailable_error(primary_exc) or "timeout" in str(primary_exc).lower() or "timed out" in str(primary_exc).lower())
            ):
                mark_primary_exhausted(
                    primary_exc,
                    self.fallback_cooldown_seconds,
                    fallback_model=self.fallback_model,
                )
                try:
                    return await self._invoke_single(
                        fallback_runnable,
                        self.fallback_model,
                        lc_messages,
                        retries=1,
                        timeout_s=max(self.timeout, 55.0),
                    )
                except asyncio.CancelledError:
                    raise
                except Exception as fb_exc:
                    raise ModelProviderError(
                        message=f"Error en principal ({self.model}) y respaldo ({self.fallback_model}): {fb_exc}",
                        model=self.fallback_model,
                    ) from fb_exc

            if self._is_rate_limit(primary_exc):
                raise ModelRateLimitError(
                    message=f"Límite de peticiones (429) alcanzado en {self.model}: {primary_exc}",
                    status_code=429,
                    model=self.model,
                ) from primary_exc
            raise ModelProviderError(
                message=f"Error al invocar {self.model}: {primary_exc}",
                model=self.model,
            ) from primary_exc

    async def ainvoke(
        self,
        messages: List[BaseMessage],
        output_format: Optional[Type[T]] = None,
        **kwargs: Any,
    ) -> ChatInvokeCompletion[Any]:
        lc_messages = _convert_messages(messages, allow_images=self.use_vision)

        if output_format is None:
            response = await self._invoke_with_retry(lc_messages, json_mode=False)
            return ChatInvokeCompletion(
                completion=_response_text(response),
                usage=_extract_usage(response),
                stop_reason="end_turn",
            )

        schema = output_format.model_json_schema()
        schema_prompt = (
            "IMPORTANT: Respond ONLY with a single valid JSON object matching this JSON Schema. "
            "Do not include explanations or markdown outside the JSON object.\n"
            f"JSON Schema:\n{json.dumps(schema, ensure_ascii=False)}"
        )

        augmented = list(lc_messages)
        if augmented and isinstance(augmented[0], LCSystemMessage):
            augmented[0] = LCSystemMessage(content=f"{augmented[0].content}\n\n{schema_prompt}")
        else:
            augmented.insert(0, LCSystemMessage(content=schema_prompt))

        try:
            response = await self._invoke_with_retry(augmented, json_mode=True)
            raw_text = _response_text(response)
            json_str = _extract_json_object(raw_text)
            parsed = output_format.model_validate_json(json_str)
            return ChatInvokeCompletion(
                completion=parsed,
                usage=_extract_usage(response),
                stop_reason="end_turn",
            )
        except ModelRateLimitError:
            raise
        except asyncio.CancelledError:
            raise
        except Exception as json_mode_exc:
            logger.debug(
                "JSON mode/parse fallback for %s (%s). Retrying plain completion...",
                self.name,
                json_mode_exc,
            )

        response = await self._invoke_with_retry(augmented, json_mode=False)
        raw_text = _response_text(response)
        json_str = _extract_json_object(raw_text)
        try:
            parsed = output_format.model_validate_json(json_str)
        except Exception as parse_exc:
            raise ModelProviderError(
                message=(
                    f"La respuesta del modelo no cumplió el esquema esperado ({output_format.__name__}): "
                    f"{parse_exc}. Extracto: {raw_text[:400]}"
                ),
                model=self.name,
            ) from parse_exc

        return ChatInvokeCompletion(
            completion=parsed,
            usage=_extract_usage(response),
            stop_reason="end_turn",
        )


def assert_compatible() -> bool:
    instance = NvidiaNIMChatModel
    return hasattr(instance, "ainvoke") and hasattr(instance, "provider") and hasattr(instance, "model_name")
