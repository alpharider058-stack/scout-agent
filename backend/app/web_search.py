"""Ultra-fast, zero-Chromium live web search and synthesis service.

Used as the primary engine for factual web searches (prices, news, specs,
comparisons) and as an automatic safety fallback whenever headless Chromium CDP
times out on low-RAM hosts (e.g. Render Free 512 MB).
"""

from __future__ import annotations

import asyncio
import html
import logging
import re
import urllib.parse
from typing import Any, Dict, List, Optional

import httpx
from langchain_core.messages import HumanMessage, SystemMessage

from .llm_wrapper import invoke_langchain_with_fallback

logger = logging.getLogger("scout.web_search")

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


def _strip_tags(raw: str) -> str:
    text = re.sub(r"<script.*?</script>", " ", raw, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<style.*?</style>", " ", text, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _unwrap_ddg_url(href: str) -> str:
    if href.startswith("//"):
        href = "https:" + href
    parsed = urllib.parse.urlparse(href)
    if "duckduckgo.com" in parsed.netloc and parsed.path.startswith("/l/"):
        qs = urllib.parse.parse_qs(parsed.query)
        target = (qs.get("uddg") or [""])[0]
        if target:
            return target
    return href


def is_interactive_browser_task(task: str) -> bool:
    """Return True only when the task genuinely needs Playwright/Chromium interaction."""
    tl = task.lower()
    if re.search(r"https?://\S+", tl):
        # Still allow simple read/summarize if no interactive verb is present
        if re.search(r"\b(clic|click|pulsa|rellena|formulario|inicia sesi|login|compra|a[ñn]ade al carrito|descarga|env[ií]a|acepta|selecciona)\b", tl):
            return True
    return bool(
        re.search(
            r"\b(rellena|formulario|inicia sesi[oó]n|log ?in|haz clic|pulsa el bot[oó]n|"
            r"a[ñn]ade al carrito|reserva en|interact[uú]a|captura de pantalla)\b",
            tl,
        )
    )


async def search_duckduckgo(query: str, *, limit: int = 8) -> List[Dict[str, str]]:
    """Fetch clean live search results from DuckDuckGo HTML (0 MB Chromium RAM)."""
    async with httpx.AsyncClient(
        timeout=12.0,
        follow_redirects=True,
        headers={"User-Agent": _USER_AGENT, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"},
    ) as client:
        resp = await client.post(
            "https://html.duckduckgo.com/html/",
            data={"q": query, "kl": "es-es"},
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Búsqueda web HTTP {resp.status_code}")

    raw_html = resp.text
    links = re.findall(
        r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>',
        raw_html,
        flags=re.DOTALL,
    )
    snippets = re.findall(
        r'class="result__snippet"[^>]*>(.*?)</(?:a|div)>',
        raw_html,
        flags=re.DOTALL,
    )

    results: List[Dict[str, str]] = []
    for idx, (href, raw_title) in enumerate(links[:limit]):
        url = _unwrap_ddg_url(html.unescape(href))
        title = _strip_tags(raw_title)
        snippet = _strip_tags(snippets[idx]) if idx < len(snippets) else ""
        if title and url.startswith("http"):
            results.append({"title": title, "url": url, "snippet": snippet})
    return results


async def _fetch_page_excerpt(client: httpx.AsyncClient, url: str, max_chars: int = 1800) -> str:
    try:
        r = await client.get(url, timeout=6.0)
        ct = (r.headers.get("content-type") or "").lower()
        if r.status_code != 200 or "html" not in ct:
            return ""
        text = _strip_tags(r.text)
        return text[:max_chars]
    except Exception:
        return ""


async def fast_web_search_answer(
    *,
    settings: Any,
    task: str,
    memory_context: Optional[List[str]] = None,
    recent_history: Optional[List[Dict[str, str]]] = None,
) -> str:
    """Search the live web with zero Chromium overhead and synthesize via primary/fallback LLM."""
    results = await search_duckduckgo(task, limit=8)
    if not results:
        return "No encontré resultados actualizados en la web para esa búsqueda."

    # Enrich top 3 pages concurrently for exact prices, specs, and dates
    async with httpx.AsyncClient(
        timeout=6.5,
        follow_redirects=True,
        headers={"User-Agent": _USER_AGENT, "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"},
    ) as client:
        excerpts = await asyncio.gather(
            *(_fetch_page_excerpt(client, r["url"]) for r in results[:3]),
            return_exceptions=True,
        )

    blocks: List[str] = []
    for idx, item in enumerate(results):
        excerpt = ""
        if idx < len(excerpts) and isinstance(excerpts[idx], str) and excerpts[idx]:
            excerpt = f"\nContenido extraído: {excerpts[idx][:1500]}"
        blocks.append(
            f"[{idx + 1}] {item['title']}\nURL: {item['url']}\nResumen: {item['snippet']}{excerpt}"
        )

    sources_text = "\n\n".join(blocks)
    memory_block = ""
    if memory_context:
        clean = "\n".join(f"- {m.strip()}" for m in memory_context[:20] if m.strip())
        if clean:
            memory_block = f"\n\nContexto del usuario (solo en su dispositivo):\n{clean}"

    system_text = (
        "Eres un asistente de investigación web rápido y preciso. "
        "Responde en español basándote EXCLUSIVAMENTE en los resultados web actuales proporcionados. "
        "Si comparas precios, productos, vuelos, noticias o datos, usa una tabla Markdown limpia y bien hecha. "
        "Incluye precios o cifras concretas cuando aparezcan en las fuentes y añade los enlaces de fuente en Markdown limpio "
        "al final o en una columna de fuente. "
        "NO uses emojis ni símbolos decorativos. NO inventes datos que no estén en los resultados."
        + memory_block
    )

    history_hint = ""
    if recent_history:
        tail = [
            f"{'Usuario' if h.get('role') == 'user' else 'Asistente'}: {str(h.get('content') or '')[:300]}"
            for h in recent_history[-4:]
            if str(h.get("content") or "").strip()
        ]
        if tail:
            history_hint = "Contexto reciente:\n" + "\n".join(tail) + "\n\n"

    user_text = (
        f"{history_hint}Pregunta del usuario: {task}\n\n"
        f"Resultados web actuales:\n{sources_text}"
    )

    resp = await invoke_langchain_with_fallback(
        settings=settings,
        messages=[SystemMessage(content=system_text), HumanMessage(content=user_text)],
        temperature=0.2,
        timeout=35.0,
    )
    text = resp.content if isinstance(resp.content, str) else str(resp.content)
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
