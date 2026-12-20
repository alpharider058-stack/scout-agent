"""NVIDIA NIM FLUX.3 Image Klein generation service.

Returns base64 data URIs directly to the client PWA so zero generated images
are written to server/PC disk.
"""

from __future__ import annotations

import logging
import re
from typing import Optional

import httpx
from langchain_openai import ChatOpenAI

logger = logging.getLogger("scout.image")


def _clean_prompt(raw: str) -> str:
    text = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
    text = text.strip().strip('"').strip("'").strip("`")
    text = re.sub(r"\s+", " ", text).strip()
    return text[:900]


async def refine_image_prompt(
    llm: ChatOpenAI,
    user_request: str,
    *,
    previous_prompt: Optional[str] = None,
) -> str:
    """Turn a user request (or iterative edit) into a crisp English FLUX prompt."""
    if previous_prompt and previous_prompt.strip():
        instruction = (
            "You are an expert prompt engineer for FLUX image generation.\n"
            "The user wants to EDIT the previous image. Keep the exact same subject, style, framing, "
            "and composition from the previous prompt, changing ONLY what the user asked.\n"
            f"Previous prompt:\n{previous_prompt.strip()}\n\n"
            f"User edit instruction:\n{user_request.strip()}\n\n"
            "Output ONLY the single updated English image prompt (no quotes, no explanations)."
        )
    else:
        instruction = (
            "You are an expert prompt engineer for FLUX image generation.\n"
            "Translate and expand the user's request into a vivid, crisp, high-detail English image prompt.\n"
            f"User request:\n{user_request.strip()}\n\n"
            "Output ONLY the single English image prompt (no quotes, no explanations)."
        )

    try:
        resp = await llm.ainvoke(instruction)
        content = resp.content if isinstance(resp.content, str) else str(resp.content)
        cleaned = _clean_prompt(content)
        if cleaned:
            return cleaned
    except Exception as exc:
        logger.debug("Prompt refinement fallback (%s)", exc)

    if previous_prompt and previous_prompt.strip():
        return f"{previous_prompt.strip()}, modified with: {user_request.strip()}"
    return user_request.strip()


async def generate_flux_image(
    *,
    api_key: str,
    invoke_url: str,
    prompt: str,
    width: int = 1024,
    height: int = 1024,
    timeout_seconds: float = 60.0,
) -> str:
    """Call NVIDIA NIM FLUX.3 Image Klein and return a data URI (image/jpeg or image/png)."""
    if not api_key.strip():
        raise ValueError("NVIDIA_IMAGE_API_KEY no está configurada.")

    headers = {
        "Authorization": f"Bearer {api_key.strip()}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    payload = {
        "prompt": prompt,
        "mode": "t2i",
        "width": width,
        "height": height,
    }

    async with httpx.AsyncClient(timeout=timeout_seconds) as client:
        response = await client.post(invoke_url, headers=headers, json=payload)

    if response.status_code != 200:
        raise RuntimeError(
            f"Error al generar imagen (HTTP {response.status_code}): {response.text[:260]}"
        )

    data = response.json()
    artifacts = data.get("artifacts") or []
    if not artifacts or not artifacts[0].get("base64"):
        raise RuntimeError("La API de imagen no devolvió ningún resultado.")

    finish_reason = str(artifacts[0].get("finishReason") or "").upper()
    if finish_reason == "CONTENT_FILTERED":
        raise RuntimeError(
            "El filtro de NVIDIA bloqueó la imagen (CONTENT_FILTERED). "
            "Prueba a describirla de otra forma o usar otro proveedor de imagen."
        )

    b64 = str(artifacts[0]["base64"])
    mime = "image/png" if b64.startswith("iVBOR") else "image/jpeg"
    return f"data:{mime};base64,{b64}"
