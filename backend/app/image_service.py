"""Image generation service backed by Pollinations.ai (FLUX, zero API key required).

Returns base64 data URIs directly to the client PWA so zero generated images
are written to server/PC disk.
"""

from __future__ import annotations

import base64
import io
import logging
import re
import urllib.parse
from typing import Optional

import httpx
from langchain_openai import ChatOpenAI
from PIL import Image

logger = logging.getLogger("scout.image")

POLLINATIONS_BASE_URL = "https://image.pollinations.ai/prompt"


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


def _strip_bottom_watermark(raw: bytes, fallback_mime: str) -> tuple[bytes, str]:
    """Crop the bottom watermark band while keeping a clean square aspect ratio."""
    try:
        with Image.open(io.BytesIO(raw)) as img:
            w, h = img.size
            if w < 128 or h < 128:
                return raw, fallback_mime
            crop_bottom = int(h * 0.915)
            side = min(w, crop_bottom)
            left = (w - side) // 2
            top = max(0, (crop_bottom - side) // 2)
            cropped = img.crop((left, top, left + side, top + side)).convert("RGB")
            buf = io.BytesIO()
            cropped.save(buf, format="JPEG", quality=92, optimize=True)
            return buf.getvalue(), "image/jpeg"
    except Exception as exc:
        logger.debug("Watermark crop skipped (%s)", exc)
        return raw, fallback_mime


async def generate_flux_image(
    *,
    api_key: str = "",
    invoke_url: str = "",
    prompt: str,
    width: int = 1024,
    height: int = 1024,
    timeout_seconds: float = 60.0,
) -> str:
    """Generate a real image via Pollinations.ai (FLUX) and return a base64 data URI."""
    encoded_prompt = urllib.parse.quote(prompt.strip()[:850], safe="")
    flux_url = (
        f"{POLLINATIONS_BASE_URL}/{encoded_prompt}"
        f"?width={width}&height={height}&nologo=true&model=flux"
    )
    fallback_url = (
        f"{POLLINATIONS_BASE_URL}/{encoded_prompt}"
        f"?width={width}&height={height}&nologo=true"
    )

    async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=True) as client:
        try:
            response = await client.get(flux_url)
            if response.status_code >= 500:
                response = await client.get(fallback_url)
        except Exception as exc:
            raise RuntimeError(
                f"Error de conexión con el generador de imágenes: {exc}"
            ) from exc

    content_type = (response.headers.get("content-type") or "").lower()
    if response.status_code == 200 and content_type.startswith("image/") and len(response.content) > 2048:
        mime = content_type.split(";", 1)[0].strip() or "image/jpeg"
        clean_bytes, clean_mime = _strip_bottom_watermark(response.content, mime)
        b64 = base64.b64encode(clean_bytes).decode("ascii")
        return f"data:{clean_mime};base64,{b64}"

    if response.status_code in (402, 429):
        match = re.search(r"Retry after (\d+)\s*s", response.text, flags=re.IGNORECASE)
        if match:
            secs = match.group(1)
            raise RuntimeError(
                f"Demasiadas imágenes seguidas. Espera {secs} segundos e inténtalo de nuevo."
            )
        raise RuntimeError(
            "Demasiadas imágenes seguidas. Espera unos segundos e inténtalo de nuevo."
        )

    raise RuntimeError(f"Error al generar imagen (HTTP {response.status_code}).")
