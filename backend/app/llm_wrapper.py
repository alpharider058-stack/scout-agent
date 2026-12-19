"""NVIDIA NIM LLM adapter wrapping langchain-openai's ChatOpenAI for browser-use.

Implements browser-use's BaseChatModel protocol while honoring:
- base_url: https://integrate.api.nvidia.com/v1
- model: qwen/Qwen4-35B-A3B (configurable via .env)
- api_key: NVIDIA_API_KEY
- Automatic retries with exponential backoff on rate limits (429) and transient timeouts
- Resilient JSON/structured-output parsing for OpenAI-compatible NIM endpoints
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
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
    # Balance braces to find matching closing brace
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
        # Collapse single text block into plain string for maximum compatibility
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
    """Adapter around langchain_openai.ChatOpenAI conforming to browser-use BaseChatModel."""

    _verified_api_keys: bool = True

    def __init__(
        self,
        *,
        model: str,
        api_key: str,
        base_url: str,
        temperature: float = 0.2,
        timeout: float = 90.0,
        max_retries: int = 3,
        use_vision: bool = False,
    ) -> None:
        self.model = model
        self.base_url = base_url
        self.use_vision = use_vision
        self.max_retries = max_retries
        self.timeout = timeout
        self._client = ChatOpenAI(
            model=model,
            api_key=api_key,
            base_url=base_url,
            temperature=temperature,
            timeout=timeout,
            max_retries=0,  # Managed explicitly below with rate-limit-aware backoff
        )

    @property
    def provider(self) -> str:
        return "nvidia-nim"

    @property
    def name(self) -> str:
        return self.model

    @property
    def model_name(self) -> str:
        return self.model

    @classmethod
    def __get_pydantic_core_schema__(cls, source_type: Any, handler: Any) -> Any:
        from pydantic_core import core_schema

        return core_schema.any_schema()

    def _is_rate_limit(self, exc: Exception) -> bool:
        msg = str(exc).lower()
        return "429" in msg or "rate limit" in msg or "too many requests" in msg or "ratelimit" in type(exc).__name__.lower()

    def _is_retryable(self, exc: Exception) -> bool:
        if self._is_rate_limit(exc):
            return True
        msg = str(exc).lower()
        return any(token in msg for token in ("timeout", "timed out", "502", "503", "504", "connection reset", "temporarily unavailable"))

    async def _invoke_with_retry(self, runnable: Any, lc_messages: List[LCBaseMessage]) -> Any:
        last_exc: Optional[Exception] = None
        for attempt in range(self.max_retries + 1):
            try:
                return await asyncio.wait_for(runnable.ainvoke(lc_messages), timeout=self.timeout + 10.0)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                last_exc = exc
                if attempt >= self.max_retries or not self._is_retryable(exc):
                    break
                delay = min(2.0 ** (attempt + 1), 20.0)
                logger.warning(
                    "NVIDIA NIM request failed (attempt %d/%d): %s. Retrying in %.1fs...",
                    attempt + 1,
                    self.max_retries + 1,
                    exc,
                    delay,
                )
                await asyncio.sleep(delay)

        if last_exc and self._is_rate_limit(last_exc):
            raise ModelRateLimitError(
                message=f"Límite de peticiones (429) alcanzado en NVIDIA NIM ({self.model}): {last_exc}",
                status_code=429,
                model=self.model,
            ) from last_exc
        raise ModelProviderError(
            message=f"Error al invocar NVIDIA NIM ({self.model}): {last_exc}",
            model=self.model,
        ) from last_exc

    async def ainvoke(
        self,
        messages: List[BaseMessage],
        output_format: Optional[Type[T]] = None,
        **kwargs: Any,
    ) -> ChatInvokeCompletion[Any]:
        lc_messages = _convert_messages(messages, allow_images=self.use_vision)

        if output_format is None:
            response = await self._invoke_with_retry(self._client, lc_messages)
            return ChatInvokeCompletion(
                completion=_response_text(response),
                usage=_extract_usage(response),
                stop_reason="end_turn",
            )

        # Build explicit JSON schema instruction so models without strict response_format succeed reliably
        schema = output_format.model_json_schema()
        schema_prompt = (
            "IMPORTANT: Respond ONLY with a single valid JSON object matching this JSON Schema. "
            "Do not include explanations or markdown outside the JSON object.\n"
            f"JSON Schema:\n{json.dumps(schema, ensure_ascii=False)}"
        )

        # 1) Try prompt-guided JSON first with json_mode where supported, else plain text JSON extraction
        augmented = list(lc_messages)
        if augmented and isinstance(augmented[0], LCSystemMessage):
            augmented[0] = LCSystemMessage(content=f"{augmented[0].content}\n\n{schema_prompt}")
        else:
            augmented.insert(0, LCSystemMessage(content=schema_prompt))

        try:
            response = await self._invoke_with_retry(
                self._client.bind(response_format={"type": "json_object"}),
                augmented,
            )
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
                self.model,
                json_mode_exc,
            )

        # 2) Fallback: plain text completion without response_format header
        response = await self._invoke_with_retry(self._client, augmented)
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
                model=self.model,
            ) from parse_exc

        return ChatInvokeCompletion(
            completion=parsed,
            usage=_extract_usage(response),
            stop_reason="end_turn",
        )


# Static structural check note: NvidiaNIMChatModel satisfies browser_use.llm.base.BaseChatModel
def assert_compatible() -> bool:
    instance = NvidiaNIMChatModel
    return hasattr(instance, "ainvoke") and hasattr(instance, "provider") and hasattr(instance, "model_name")
