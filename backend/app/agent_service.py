"""Autonomous Agent orchestrator combining browser-use, Obsidian, Skills, and MCP."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import re
from typing import Any, Dict, List, Literal, Optional

from browser_use import ActionResult, Agent, BrowserProfile, BrowserSession, Tools
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field

from .config import Settings
from .google_mcp_service import (
    GOOGLE_TOOL_NAMES,
    execute_google_tool,
    get_google_function_declarations,
)
from .image_service import generate_flux_image, refine_image_prompt
from .llm_wrapper import NvidiaNIMChatModel, invoke_langchain_with_fallback
from .mcp_service import MCPService, build_pydantic_model_from_schema
from .models import AgentEvent, BrowserFrame, MCPToolInfo
from .obsidian_service import ObsidianService
from .push_service import PushService
from .skills_service import SkillsService
from .web_search import fast_web_search_answer, is_interactive_browser_task
from .ws_manager import WebSocketManager

logger = logging.getLogger(__name__)


# --- Pydantic parameter models for native Obsidian & Skills tools ---

class SearchNotesParams(BaseModel):
    query: str = Field(default="", description="Texto a buscar en título, nombre o contenido de las notas.")
    tag: str = Field(default="", description="Etiqueta opcional (sin #) para filtrar notas.")
    limit: int = Field(default=10, ge=1, le=50, description="Máximo de resultados a devolver.")


class ReadNoteParams(BaseModel):
    note_name: str = Field(..., description="Nombre de la nota (sin .md), wikilink [[nota]] o ruta relativa.")


class WriteNoteParams(BaseModel):
    title_or_path: str = Field(..., description="Título o ruta relativa (ej. 'Investigacion/Informe IA').")
    content: str = Field(..., description="Contenido en Markdown (admite wikilinks [[nota]]).")
    tags: List[str] = Field(default_factory=list, description="Etiquetas YAML opcionales (sin #).")
    mode: str = Field(
        default="upsert",
        description="Modo de escritura: 'upsert' (crear o reemplazar), 'append' (añadir al final), 'create' (solo crear), 'overwrite'.",
    )


class ListNotesParams(BaseModel):
    limit: int = Field(default=20, ge=1, le=100, description="Número máximo de notas recientes a listar.")


class LoadSkillParams(BaseModel):
    skill_slug: str = Field(..., description="Identificador/slug de la skill a cargar (ej. 'investigacion-profunda').")


def _safe_dump_action(action_obj: Any) -> Dict[str, Any]:
    if action_obj is None:
        return {}
    if hasattr(action_obj, "model_dump"):
        try:
            dumped = action_obj.model_dump(exclude_none=True, exclude_unset=True)
            if isinstance(dumped, dict):
                return dumped
        except Exception:
            pass
    if isinstance(action_obj, dict):
        return action_obj
    return {"raw": str(action_obj)}


class AgentService:
    """Coordinates a single active autonomous agent task with live browser streaming."""

    def __init__(
        self,
        *,
        settings: Settings,
        ws_manager: WebSocketManager,
        obsidian: ObsidianService,
        skills: SkillsService,
        mcp: MCPService,
        push: Optional[PushService] = None,
    ) -> None:
        self.settings = settings
        self.ws = ws_manager
        self.obsidian = obsidian
        self.skills = skills
        self.mcp = mcp
        self.push = push

        self._run_task: Optional[asyncio.Task[Any]] = None
        self._frame_task: Optional[asyncio.Task[Any]] = None
        self._active_agent: Optional[Agent] = None
        self._active_browser: Optional[BrowserSession] = None
        self._stop_requested: bool = False
        self._last_frame_hash: str = ""
        self._run_lock = asyncio.Lock()

    @property
    def is_running(self) -> bool:
        return self._run_task is not None and not self._run_task.done()

    async def start_task(
        self,
        *,
        task: str,
        active_skills: Optional[List[str]] = None,
        referenced_notes: Optional[List[str]] = None,
        memory_context: Optional[List[str]] = None,
        recent_history: Optional[List[Dict[str, str]]] = None,
        last_image_prompt: str = "",
        attachments: Optional[List[Dict[str, Any]]] = None,
        google_access_token: str = "",
        max_steps: Optional[int] = None,
    ) -> Dict[str, Any]:
        async with self._run_lock:
            if self.is_running:
                raise RuntimeError("Ya hay una tarea en ejecución. Detenla antes de iniciar otra.")

            if not self.settings.nvidia_key_configured:
                raise ValueError(
                    "NVIDIA_API_KEY no está configurada. Añade tu clave válida en .env y reinicia el servicio."
                )

            safe_attachments = attachments or []
            self._stop_requested = False
            self._last_frame_hash = ""
            steps_limit = max_steps or self.settings.agent_max_steps

            display_attachments: List[Dict[str, Any]] = []
            for att in safe_attachments[:6]:
                item: Dict[str, Any] = {
                    "id": str(att.get("id") or ""),
                    "name": str(att.get("name") or "archivo")[:160],
                    "mime_type": str(att.get("mime_type") or "application/octet-stream"),
                    "kind": str(att.get("kind") or "file"),
                    "size": int(att.get("size") or 0),
                }
                data_url = str(att.get("data_url") or "")
                # Keep inline preview ONLY for images to avoid bloating WebSocket/localStorage
                if item["kind"] == "image" and data_url.startswith("data:image/") and len(data_url) <= 2_000_000:
                    item["preview"] = data_url
                display_attachments.append(item)

            await self.ws.set_status("running", task=task or "Archivo adjunto", step=0)
            await self.ws.emit_event(
                AgentEvent(
                    kind="user",
                    title="Nueva tarea iniciada",
                    detail=task,
                    payload={
                        "active_skills": active_skills or [],
                        "referenced_notes": referenced_notes or [],
                        "attachments": display_attachments,
                        "max_steps": steps_limit,
                    },
                )
            )

            self._run_task = asyncio.create_task(
                self._execute_task(
                    task=task,
                    explicit_skills=active_skills or [],
                    referenced_notes=referenced_notes or [],
                    memory_context=memory_context or [],
                    recent_history=recent_history or [],
                    last_image_prompt=last_image_prompt or "",
                    attachments=safe_attachments,
                    google_access_token=google_access_token or "",
                    max_steps=steps_limit,
                )
            )
            return {"status": "running", "task": task, "max_steps": steps_limit}

    async def _classify_task_mode(
        self,
        task: str,
        *,
        has_previous_image: bool = False,
    ) -> Literal["fast", "deep", "browser", "image_gen", "image_edit"]:
        """Decide intelligently whether to answer fast, think deeply, browse web, or generate/edit an image."""
        t = task.strip()
        tl = t.lower()

        # Instant zero-latency fast paths
        if re.search(r"https?://|www\.", tl):
            return "browser"

        image_edit_re = re.compile(
            r"\b(edita|editar|modifica|modificar|cambia|cambiar|cámbiale|ponle|añádele|quítale|"
            r"hazlo más|hazla más|mismo logo|misma imagen|esa imagen|esa foto|el fondo)\b",
            re.IGNORECASE,
        )
        image_gen_re = re.compile(
            r"\b(genera|generar|crea|crear|créame|dibuja|dibujar|dibújame|diseña|diseñar|"
            r"hazme|haz)\s+(una?\s+)?(imagen|foto|ilustraci[oó]n|logo|icono|fondo de pantalla|wallpaper|p[oó]ster|dibujo|arte)\b",
            re.IGNORECASE,
        )
        if has_previous_image and image_edit_re.search(tl):
            return "image_edit"
        if image_gen_re.search(tl):
            return "image_gen"

        browser_keywords = (
            "busca", "buscar", "google", "internet", "web", "página", "pagina", "sitio",
            "vuelo", "vuelos", "hotel", "hoteles", "precio", "precios", "hoy", "ahora",
            "actual", "actuales", "noticias", "última", "ultima", "últimas", "ultimas",
            "tiempo en", "clima", "cotización", "cotizacion", "dolar", "dólar", "euro",
            "bitcoin", "partido", "resultado", "entra en", "abre ", "visita ", "consulta ",
            "descarga", "compra", "amazon", "youtube", "reddit", "twitter", "wikipedia",
        )
        if any(k in tl for k in browser_keywords):
            return "browser"

        greeting_re = re.compile(
            r"^(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|qu[eé] tal|c[oó]mo est[aá]s)"
            r"([\s,]+(qu[eé] tal|c[oó]mo est[aá]s|est[aá]s|todo bien|amigo|bro))*"
            r"[\s!?.,¡¿]*$|"
            r"^(gracias|muchas gracias|ok|vale|perfecto|adi[oó]s|hasta luego)[\s!?.,¡¿]*$",
            re.IGNORECASE,
        )
        if len(t) <= 45 and greeting_re.match(t):
            return "fast"

        # Smart LLM router (~0.4–1s) with automatic Gemini -> Nemotron fallback
        try:
            edit_line = (
                "- image_edit: el usuario quiere modificar o cambiar la imagen generada anteriormente.\n"
                if has_previous_image
                else ""
            )
            router_prompt = (
                "Clasifica la petición del usuario en EXACTAMENTE una palabra:\n"
                "- image_gen: pide generar, crear, dibujar o diseñar una imagen, foto, logo, ilustración o wallpaper.\n"
                f"{edit_line}"
                "- fast: saludos, charla normal, preguntas breves, datos generales sencillos.\n"
                "- deep: razonamiento profundo, código, arquitectura, planes detallados, redacción larga, análisis o comparativas sin datos en tiempo real.\n"
                "- browser: necesita navegar en Internet, buscar información actual/en vivo, precios, noticias, URLs o interactuar con webs.\n\n"
                f"Petición: {t[:600]}\n"
                "Responde SOLO con una palabra."
            )
            resp = await invoke_langchain_with_fallback(
                settings=self.settings,
                messages=router_prompt,
                temperature=0.0,
                timeout=12.0,
            )
            raw = (resp.content if isinstance(resp.content, str) else str(resp.content)).strip().lower()
            raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
            if has_previous_image and "image_edit" in raw:
                return "image_edit"
            if "image_gen" in raw:
                return "image_gen"
            if "browser" in raw:
                return "browser"
            if "deep" in raw:
                return "deep"
            return "fast"
        except Exception as exc:
            logger.debug("Router fallback to deep/fast (%s)", exc)
            return "deep" if len(t) > 90 else "fast"

    @staticmethod
    def _parse_data_url(data_url: str, fallback_mime: str) -> tuple[str, bytes]:
        if data_url.startswith("data:") and "," in data_url:
            header, b64_part = data_url.split(",", 1)
            mime = header[5:].split(";", 1)[0].strip() or fallback_mime
            return mime, base64.b64decode(b64_part)
        return fallback_mime, base64.b64decode(data_url)

    @staticmethod
    def _is_text_like(mime: str, name: str) -> bool:
        ml = mime.lower()
        nl = name.lower()
        if ml.startswith("text/") or ml in (
            "application/json",
            "application/xml",
            "application/javascript",
            "application/x-yaml",
            "application/csv",
        ):
            return True
        return nl.endswith(
            (
                ".txt", ".md", ".csv", ".json", ".xml", ".yaml", ".yml",
                ".py", ".js", ".ts", ".tsx", ".jsx", ".html", ".css",
                ".sql", ".log", ".ini", ".toml", ".sh", ".env",
            )
        )

    async def _run_multimodal_response(
        self,
        *,
        task: str,
        attachments: List[Dict[str, Any]],
        memory_context: List[str],
        recent_history: List[Dict[str, str]],
    ) -> str:
        """Analyze images, videos, audios, PDFs, and files natively with Gemini 3.5 Flash Lite."""
        memory_block = ""
        if memory_context:
            clean_mem = "\n".join(f"- {m.strip()}" for m in memory_context[:30] if m.strip())
            if clean_mem:
                memory_block = (
                    "\n\nRecuerdos del usuario (guardados solo en su dispositivo; úsalos con naturalidad):\n"
                    + clean_mem
                )

        system_text = (
            "Eres un asistente personal inteligente y multimodal. "
            "Analiza con precisión todos los archivos adjuntos (imágenes, vídeos, audios, PDFs o documentos) "
            "y responde en español de forma clara, directa y útil. "
            "Siempre que compares datos o listes elementos estructurados, usa tablas Markdown limpias y bien hechas. "
            "NO uses emojis ni símbolos decorativos innecesarios."
            + memory_block
        )

        prompt_text = task.strip() or (
            "Analiza este archivo adjunto y explícame lo más importante de forma clara."
        )

        is_gemini = "generativelanguage.googleapis.com" in (self.settings.nvidia_base_url or "").lower() or (
            "gemini" in (self.settings.nvidia_model or "").lower()
        )

        if is_gemini:
            from google import genai
            from google.genai import types

            parts: List[Any] = []
            for att in attachments[:6]:
                name = str(att.get("name") or "archivo")
                fallback_mime = str(att.get("mime_type") or "application/octet-stream")
                data_url = str(att.get("data_url") or "")
                try:
                    mime, raw = self._parse_data_url(data_url, fallback_mime)
                except Exception as exc:
                    raise RuntimeError(f"No se pudo leer el adjunto '{name}': {exc}") from exc

                if len(raw) > 18 * 1024 * 1024:
                    raise RuntimeError(
                        f"El archivo '{name}' supera el límite de 18 MB."
                    )

                if self._is_text_like(mime, name):
                    decoded = raw.decode("utf-8", errors="replace")[:120000]
                    parts.append(f"\n[Archivo adjunto: {name}]\n{decoded}\n[/Archivo adjunto]\n")
                else:
                    parts.append(types.Part.from_bytes(data=raw, mime_type=mime))

            history_lines: List[str] = []
            for item in recent_history[-6:]:
                role = item.get("role")
                content = str(item.get("content") or "").strip()
                if content:
                    label = "Usuario" if role == "user" else "Asistente"
                    history_lines.append(f"{label}: {content[:1200]}")

            full_prompt = prompt_text
            if history_lines:
                full_prompt = (
                    "Contexto reciente de la conversación:\n"
                    + "\n".join(history_lines)
                    + "\n\nSolicitud actual:\n"
                    + prompt_text
                )
            parts.append(full_prompt)

            def _call_gemini() -> str:
                client = genai.Client(api_key=self.settings.nvidia_api_key)
                resp = client.models.generate_content(
                    model=self.settings.nvidia_model,
                    contents=parts,
                    config=types.GenerateContentConfig(
                        system_instruction=system_text,
                        temperature=0.35,
                    ),
                )
                return (resp.text or "").strip()

            text = await asyncio.wait_for(
                asyncio.to_thread(_call_gemini),
                timeout=max(90.0, float(self.settings.llm_timeout_seconds)),
            )
            return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()

        # Fallback for non-Gemini OpenAI-compatible providers (images + text files)
        content_blocks: List[Any] = [{"type": "text", "text": prompt_text}]
        for att in attachments[:6]:
            name = str(att.get("name") or "archivo")
            fallback_mime = str(att.get("mime_type") or "application/octet-stream")
            data_url = str(att.get("data_url") or "")
            if fallback_mime.startswith("image/"):
                content_blocks.append({"type": "image_url", "image_url": {"url": data_url}})
            elif self._is_text_like(fallback_mime, name):
                _, raw = self._parse_data_url(data_url, fallback_mime)
                decoded = raw.decode("utf-8", errors="replace")[:80000]
                content_blocks.append(
                    {"type": "text", "text": f"\n[Archivo adjunto: {name}]\n{decoded}\n"}
                )
        llm = ChatOpenAI(
            model=self.settings.nvidia_model,
            api_key=self.settings.nvidia_api_key,
            base_url=self.settings.nvidia_base_url,
            temperature=0.35,
            timeout=self.settings.llm_timeout_seconds,
            max_retries=self.settings.llm_max_retries,
        )
        resp = await asyncio.wait_for(
            llm.ainvoke([SystemMessage(content=system_text), HumanMessage(content=content_blocks)]),
            timeout=self.settings.llm_timeout_seconds,
        )
        text = resp.content if isinstance(resp.content, str) else str(resp.content)
        return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()

    @staticmethod
    def _mentions_google_workspace(task: str) -> bool:
        tl = task.lower()
        return bool(
            re.search(
                r"\b(gmail|correo|correos|email|emails|bandeja|inbox|calendar|calendario|"
                r"agenda|evento|eventos|reuni[oó]n|reuniones|cita|citas|drive|google drive|"
                r"google docs|google sheets|mi hoja|mis archivos)\b",
                tl,
            )
        )

    async def _run_google_tools_response(
        self,
        *,
        task: str,
        google_access_token: str,
        memory_context: List[str],
        recent_history: List[Dict[str, str]],
    ) -> str:
        """Execute Gmail / Calendar / Drive tools natively via Gemini function calling."""
        from google import genai
        from google.genai import types

        memory_block = ""
        if memory_context:
            clean_mem = "\n".join(f"- {m.strip()}" for m in memory_context[:25] if m.strip())
            if clean_mem:
                memory_block = "\n\nRecuerdos del usuario:\n" + clean_mem

        system_text = (
            "Eres un asistente personal inteligente con acceso directo a la cuenta de Google del usuario "
            "(Gmail, Google Calendar y Google Drive). Usa las herramientas necesarias para consultar o crear "
            "lo que te pida y responde en español de forma clara y compacta. "
            "Cuando muestres correos, eventos o archivos, usa tablas Markdown limpias y bien hechas. "
            "NO uses emojis ni símbolos decorativos."
            + memory_block
        )

        history_lines: List[str] = []
        for item in recent_history[-6:]:
            role = item.get("role")
            content = str(item.get("content") or "").strip()
            if content:
                history_lines.append(f"{'Usuario' if role == 'user' else 'Asistente'}: {content[:800]}")

        user_prompt = task.strip()
        if history_lines:
            user_prompt = "Contexto reciente:\n" + "\n".join(history_lines) + "\n\nSolicitud actual:\n" + user_prompt

        client = genai.Client(api_key=self.settings.nvidia_api_key)
        config = types.GenerateContentConfig(
            system_instruction=system_text,
            tools=[types.Tool(function_declarations=get_google_function_declarations())],
            temperature=0.25,
        )
        contents: List[Any] = [types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)])]

        for _ in range(4):
            resp = await asyncio.wait_for(
                asyncio.to_thread(
                    lambda c=contents: client.models.generate_content(
                        model=self.settings.nvidia_model,
                        contents=c,
                        config=config,
                    )
                ),
                timeout=max(60.0, float(self.settings.llm_timeout_seconds)),
            )

            fn_calls = getattr(resp, "function_calls", None) or []
            if not fn_calls:
                return (resp.text or "").strip()

            if resp.candidates and resp.candidates[0].content:
                contents.append(resp.candidates[0].content)

            response_parts: List[Any] = []
            for fc in fn_calls:
                fn_name = str(fc.name or "")
                fn_args = dict(fc.args or {}) if getattr(fc, "args", None) else {}
                if fn_name in GOOGLE_TOOL_NAMES:
                    result = await execute_google_tool(
                        access_token=google_access_token,
                        name=fn_name,
                        args=fn_args,
                    )
                else:
                    result = {"error": f"Herramienta no disponible: {fn_name}"}
                response_parts.append(
                    types.Part.from_function_response(name=fn_name, response=result)
                )
            contents.append(types.Content(role="user", parts=response_parts))

        return "He completado la consulta en tu cuenta de Google."

    async def _run_direct_response(
        self,
        *,
        task: str,
        mode: Literal["fast", "deep"],
        memory_context: List[str],
        recent_history: List[Dict[str, str]],
    ) -> str:
        """Answer directly without spinning up Chromium (much faster and lighter on RAM)."""
        memory_block = ""
        if memory_context:
            clean_mem = "\n".join(f"- {m.strip()}" for m in memory_context[:30] if m.strip())
            if clean_mem:
                memory_block = (
                    "\n\nRecuerdos del usuario (guardados solo en su dispositivo; úsalos con naturalidad):\n"
                    + clean_mem
                )

        if mode == "fast":
            system_text = (
                "Eres un asistente personal natural, cercano e inteligente. "
                "Responde de forma rápida, directa y concisa en español (1 a 4 frases salvo que haga falta más). "
                "NO enumeres tus capacidades ni hables de navegar por sitios web o rellenar formularios a menos que te lo pregunten. "
                "NO uses emojis ni símbolos decorativos. "
                "Si muestras una lista comparativa, usa una tabla Markdown limpia."
                + memory_block
            )
            temp = 0.45
        else:
            system_text = (
                "Eres un asistente experto con razonamiento profundo. "
                "Analiza el problema a fondo y entrega una respuesta clara, bien estructurada y completa en español. "
                "Siempre que compares opciones, pasos, datos o especificaciones, usa tablas Markdown limpias y bien hechas. "
                "NO uses emojis ni símbolos decorativos innecesarios."
                + memory_block
            )
            temp = 0.3

        messages: List[Any] = [SystemMessage(content=system_text)]
        for item in recent_history[-8:]:
            role = item.get("role")
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            if role == "user":
                messages.append(HumanMessage(content=content[:2000]))
            elif role == "assistant":
                messages.append(AIMessage(content=content[:2500]))
        messages.append(HumanMessage(content=task))

        resp = await invoke_langchain_with_fallback(
            settings=self.settings,
            messages=messages,
            temperature=temp,
            timeout=self.settings.llm_timeout_seconds,
        )
        text = resp.content if isinstance(resp.content, str) else str(resp.content)
        text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
        return text

    def _build_browser_llm(self) -> NvidiaNIMChatModel:
        """Build fast primary (Gemini) LLM with automatic NVIDIA Nemotron failover."""
        return NvidiaNIMChatModel(
            model=self.settings.nvidia_model,
            api_key=self.settings.nvidia_api_key,
            base_url=self.settings.nvidia_base_url,
            temperature=self.settings.llm_temperature,
            timeout=min(45.0, float(self.settings.llm_timeout_seconds)),
            max_retries=self.settings.llm_max_retries,
            use_vision=self.settings.use_vision,
            fallback_model=self.settings.fallback_model,
            fallback_api_key=self.settings.fallback_api_key,
            fallback_base_url=self.settings.fallback_base_url,
            fallback_cooldown_seconds=self.settings.fallback_cooldown_seconds,
        )

    def _build_fast_browser_profile(self, *, headless: Optional[bool] = None) -> BrowserProfile:
        """High-speed, low-RAM Chromium profile tuned for fast browser-use execution."""
        args = [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--disable-extensions",
            "--disable-background-networking",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--disable-ipc-flooding-protection",
            "--disable-component-update",
            "--disable-sync",
            "--disable-default-apps",
            "--disable-features=TranslateUI,OptimizationHints,MediaRouter",
            "--js-flags=--max-old-space-size=384",
            "--no-first-run",
            "--mute-audio",
        ]
        # Skip loading heavy images when running DOM/text-only mode (2x-4x faster loads!)
        if not self.settings.use_vision:
            args.append("--blink-settings=imagesEnabled=false")

        return BrowserProfile(
            headless=self.settings.browser_headless if headless is None else headless,
            window_size={
                "width": self.settings.browser_viewport_width,
                "height": self.settings.browser_viewport_height,
            },
            viewport={
                "width": self.settings.browser_viewport_width,
                "height": self.settings.browser_viewport_height,
            },
            chromium_sandbox=False,
            keep_alive=False,
            enable_default_extensions=False,
            highlight_elements=False,
            dom_highlight_elements=False,
            interaction_highlight_duration=0.0,
            minimum_wait_page_load_time=self.settings.browser_min_page_load_wait,
            wait_for_network_idle_page_load_time=self.settings.browser_network_idle_wait,
            wait_between_actions=self.settings.browser_wait_between_actions,
            args=args,
        )

    async def run_web_tool_task(
        self,
        *,
        task: str,
        memory_context: Optional[List[str]] = None,
        max_steps: int = 12,
    ) -> str:
        """Execute a web task for Gemini 4 Live tool calls.

        Uses ultra-fast zero-Chromium live search by default (0 MB RAM, 1-3s,
        never hits Render CDP timeouts), reserving Playwright only for genuinely
        interactive tasks — with automatic fallback if Chromium CDP is slow.
        """
        if not self.settings.nvidia_key_configured and not self.settings.fallback_configured:
            return "No hay ninguna API key configurada para buscar en la web."

        if not is_interactive_browser_task(task):
            try:
                return await fast_web_search_answer(
                    settings=self.settings,
                    task=task,
                    memory_context=memory_context,
                )
            except Exception as exc:
                logger.warning("Fast web search failed (%s), falling back to Chromium.", exc)

        profile = self._build_fast_browser_profile(headless=True)
        session = BrowserSession(browser_profile=profile)
        llm = self._build_browser_llm()
        mem_block = ""
        if memory_context:
            items = "\n".join(f"- {m.strip()}" for m in memory_context[:20] if m.strip())
            if items:
                mem_block = f"\n\nPreferencias conocidas del usuario (almacenadas en su dispositivo):\n{items}"

        system_ext = (
            "Eres un asistente rápido con navegador en segundo plano. "
            "Responde en español de forma clara y concisa, sin emojis ni símbolos decorativos. "
            "Si comparas opciones, precios, vuelos o listas, incluye una tabla Markdown bien construida. "
            "Si aparece un banner de cookies, ciérralo (rechazar/solo necesarias o aceptar). "
            "Si aparece un CAPTCHA o reto anti-bot, NO intentes eludirlo; repórtalo con la URL."
            + mem_block
        )

        try:
            agent = Agent(
                task=task,
                llm=llm,
                browser_session=session,
                tools=self._build_tools(),
                use_vision=self.settings.use_vision,
                extend_system_message=system_ext,
                llm_timeout=int(self.settings.llm_timeout_seconds),
                step_timeout=int(self.settings.agent_step_timeout_seconds),
                max_actions_per_step=self.settings.agent_max_actions_per_step,
                enable_planning=False,
                flash_mode=True,
                max_history_items=10,
                max_clickable_elements_length=28000,
                calculate_cost=False,
                generate_gif=False,
                use_judge=False,
            )
            history = await agent.run(max_steps=max_steps)
            result = str(history.final_result() or "").strip() if history else ""
            return result or "No se encontró información concreta en la web para esa búsqueda."
        except Exception as exc:
            logger.warning("Chromium web tool failed (%s); falling back to fast live search.", exc)
            try:
                return await fast_web_search_answer(
                    settings=self.settings,
                    task=task,
                    memory_context=memory_context,
                )
            except Exception as fb_exc:
                return f"No se pudo completar la búsqueda web: {fb_exc}"
        finally:
            try:
                await asyncio.wait_for(session.stop(), timeout=5.0)
            except Exception:
                pass
            try:
                await asyncio.wait_for(session.kill(), timeout=4.0)
            except Exception:
                pass

    async def stop_task(self) -> Dict[str, Any]:
        if not self.is_running:
            return {"status": self.ws.status, "stopped": False}

        self._stop_requested = True
        await self.ws.set_status("stopping")
        await self.ws.emit_event(
            AgentEvent(
                kind="system",
                title="Deteniendo tarea",
                detail="Cancelando agente y cerrando Chromium de forma segura…",
            )
        )

        # Signal browser-use agent to stop politely first
        if self._active_agent is not None:
            try:
                self._active_agent.stop()
            except Exception:
                pass

        # Cancel background frame streamer
        await self._cancel_frame_task()

        # Cancel main run task if still alive after brief grace window
        if self._run_task is not None and not self._run_task.done():
            try:
                await asyncio.wait_for(asyncio.shield(self._run_task), timeout=4.0)
            except asyncio.TimeoutError:
                self._run_task.cancel()
                try:
                    await self._run_task
                except asyncio.CancelledError:
                    pass
            except asyncio.CancelledError:
                pass

        await self._cleanup_browser()
        await self.ws.set_status("idle")
        return {"status": "idle", "stopped": True}

    async def clear_session(self) -> Dict[str, Any]:
        if self.is_running:
            await self.stop_task()
        self._last_frame_hash = ""
        await self.ws.clear_session()
        return {"status": "idle", "cleared": True}

    async def shutdown(self) -> None:
        if self.is_running:
            await self.stop_task()
        else:
            await self._cancel_frame_task()
            await self._cleanup_browser()

    # --- Tool Registration ---

    def _build_tools(self) -> Tools:
        """Register native Obsidian, dynamic Skills, and discovered MCP tools into browser-use."""
        tools = Tools()
        obsidian = self.obsidian
        skills = self.skills
        mcp = self.mcp
        ws = self.ws

        # 1) Obsidian native actions
        @tools.action(
            "Busca notas en el Vault de Obsidian por título, contenido o etiqueta. Úsala antes de investigar o para recuperar memoria previa.",
            param_model=SearchNotesParams,
        )
        async def obsidian_search_notes(params: SearchNotesParams) -> ActionResult:
            results = obsidian.search_notes(query=params.query, tag=params.tag, limit=params.limit)
            await ws.emit_event(
                AgentEvent(
                    kind="obsidian",
                    title=f"Búsqueda en Obsidian ({len(results)} resultados)",
                    detail=f"query='{params.query}'" + (f" tag='#{params.tag}'" if params.tag else ""),
                    payload={"results": [r.model_dump() for r in results]},
                )
            )
            if not results:
                return ActionResult(extracted_content="No se encontraron notas en Obsidian que coincidan.")
            lines = [
                f"- [[{r.name}]] ({r.relative_path}) | tags: {', '.join('#'+t for t in r.tags) or 'ninguna'}\n  {r.excerpt}"
                for r in results
            ]
            return ActionResult(extracted_content="Notas encontradas en Obsidian:\n" + "\n".join(lines))

        @tools.action(
            "Lee el contenido completo de una nota Markdown del Vault de Obsidian (incluyendo frontmatter YAML y wikilinks).",
            param_model=ReadNoteParams,
        )
        async def obsidian_read_note(params: ReadNoteParams) -> ActionResult:
            note = obsidian.read_note(params.note_name)
            if not note:
                await ws.emit_event(
                    AgentEvent(
                        kind="obsidian",
                        title="Nota no encontrada en Obsidian",
                        detail=params.note_name,
                    )
                )
                return ActionResult(extracted_content=f"La nota '{params.note_name}' no existe en el Vault.")
            await ws.emit_event(
                AgentEvent(
                    kind="obsidian",
                    title=f"Lectura de nota: [[{note.name}]]",
                    detail=note.relative_path,
                    payload={
                        "title": note.title,
                        "tags": note.tags,
                        "wikilinks": note.wikilinks,
                        "frontmatter": note.frontmatter,
                    },
                )
            )
            content = note.content
            if len(content) > 6000:
                content = content[:6000].rstrip() + "\n... [contenido truncado]"
            header = (
                f"Nota: [[{note.name}]] ({note.relative_path})\n"
                f"Título: {note.title}\n"
                f"Tags: {', '.join('#'+t for t in note.tags) or 'ninguna'}\n"
                f"Wikilinks: {', '.join('[['+w+']]' for w in note.wikilinks) or 'ninguno'}\n\n"
            )
            return ActionResult(extracted_content=header + content)

        @tools.action(
            "Crea o actualiza una nota Markdown en el Vault de Obsidian para guardar investigaciones, resúmenes o memoria persistente.",
            param_model=WriteNoteParams,
        )
        async def obsidian_write_note(params: WriteNoteParams) -> ActionResult:
            try:
                mode = params.mode if params.mode in ("create", "overwrite", "append", "upsert") else "upsert"
                note = obsidian.write_note(
                    params.title_or_path,
                    params.content,
                    tags=params.tags,
                    mode=mode,
                )
                await ws.emit_event(
                    AgentEvent(
                        kind="obsidian",
                        title=f"Nota guardada: [[{note.name}]]",
                        detail=f"Modo: {mode} · Ruta: {note.relative_path}",
                        payload={"tags": note.tags, "relative_path": note.relative_path, "mode": mode},
                    )
                )
                return ActionResult(
                    extracted_content=f"Nota [[{note.name}]] guardada correctamente en '{note.relative_path}' (modo {mode})."
                )
            except Exception as exc:
                return ActionResult(error=f"Error escribiendo nota en Obsidian: {exc}")

        @tools.action(
            "Lista las notas más recientes del Vault de Obsidian.",
            param_model=ListNotesParams,
        )
        async def obsidian_list_notes(params: ListNotesParams) -> ActionResult:
            notes = obsidian.list_notes(limit=params.limit)
            await ws.emit_event(
                AgentEvent(
                    kind="obsidian",
                    title=f"Listado del Vault ({len(notes)} notas)",
                    detail=obsidian.vault_path.name,
                )
            )
            if not notes:
                return ActionResult(extracted_content="El Vault de Obsidian está vacío o no accesible.")
            lines = [f"- [[{n.name}]] ({n.relative_path}) — {n.title}" for n in notes]
            return ActionResult(extracted_content="\n".join(lines))

        # 2) Dynamic skill loader action
        @tools.action(
            "Carga dinámicamente el contenido y reglas de una Skill del sistema por su slug cuando la tarea lo requiera.",
            param_model=LoadSkillParams,
        )
        async def load_skill(params: LoadSkillParams) -> ActionResult:
            skill = skills.get_skill(params.skill_slug)
            if not skill:
                return ActionResult(extracted_content=f"Skill '{params.skill_slug}' no encontrada.")
            await ws.emit_event(
                AgentEvent(
                    kind="skill",
                    title=f"Skill cargada dinámicamente: @{skill.slug}",
                    detail=skill.description,
                    payload={"source": skill.source, "name": skill.name},
                )
            )
            return ActionResult(
                extracted_content=(
                    f"Reglas activadas para @{skill.slug} ({skill.name}):\n\n{skill.body}"
                )
            )

        # 3) Dynamically discovered MCP tools
        for tool_info in mcp.list_tools():
            self._register_mcp_tool(tools, tool_info)

        return tools

    def _register_mcp_tool(self, tools: Tools, info: MCPToolInfo) -> None:
        """Bind one discovered MCP tool into browser-use's Tools registry."""
        mcp = self.mcp
        ws = self.ws
        model_name = f"MCP_{info.registered_name}_Params"
        param_model = build_pydantic_model_from_schema(model_name, info.input_schema)
        description = f"[MCP:{info.server_name}] {info.description or info.tool_name}"

        async def _mcp_handler(params: BaseModel) -> ActionResult:
            raw_args = params.model_dump(by_alias=True, exclude_none=True)
            await ws.emit_event(
                AgentEvent(
                    kind="mcp",
                    title=f"MCP · {info.server_name}.{info.tool_name}",
                    detail="Invocando herramienta externa…",
                    payload={"server": info.server_name, "tool": info.tool_name, "arguments": raw_args},
                )
            )
            try:
                output = await mcp.call_tool(info.server_name, info.tool_name, raw_args)
                truncated = output[:5000] + ("\n... [truncado]" if len(output) > 5000 else "")
                await ws.emit_event(
                    AgentEvent(
                        kind="mcp",
                        title=f"MCP respuesta · {info.server_name}.{info.tool_name}",
                        detail=truncated[:260] + ("…" if len(truncated) > 260 else ""),
                        payload={"server": info.server_name, "tool": info.tool_name, "result": truncated[:2000]},
                    )
                )
                return ActionResult(extracted_content=truncated)
            except Exception as exc:
                err_msg = f"Error en MCP {info.server_name}.{info.tool_name}: {exc}"
                await ws.emit_event(
                    AgentEvent(
                        kind="error",
                        title=f"Fallo MCP · {info.server_name}.{info.tool_name}",
                        detail=str(exc),
                    )
                )
                return ActionResult(error=err_msg)

        _mcp_handler.__name__ = info.registered_name
        tools.registry.action(description, param_model=param_model)(_mcp_handler)

    # --- Execution & Live Browser Streaming ---

    async def _capture_and_emit_frame(self, *, step: Optional[int] = None, force: bool = False) -> None:
        browser = self._active_browser
        if browser is None:
            return
        try:
            url = ""
            try:
                url = await asyncio.wait_for(browser.get_current_page_url(), timeout=2.5)
            except Exception:
                url = self.ws.current_url

            img_bytes = await asyncio.wait_for(
                browser.take_screenshot(
                    format="jpeg",
                    quality=self.settings.screenshot_quality,
                    full_page=False,
                ),
                timeout=4.0,
            )
            if not img_bytes:
                return

            digest = hashlib.md5(img_bytes).hexdigest()
            if not force and digest == self._last_frame_hash:
                return
            self._last_frame_hash = digest

            b64 = base64.b64encode(img_bytes).decode("ascii")
            await self.ws.emit_frame(
                BrowserFrame(
                    image=b64,
                    url=url or "",
                    step=step,
                    width=self.settings.browser_viewport_width,
                    height=self.settings.browser_viewport_height,
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("Frame capture skipped: %s", exc)

    async def _frame_stream_loop(self) -> None:
        interval = max(0.35, float(self.settings.screenshot_interval_seconds))
        while not self._stop_requested:
            await self._capture_and_emit_frame(step=self.ws.current_step)
            await asyncio.sleep(interval)

    async def _cancel_frame_task(self) -> None:
        if self._frame_task is not None and not self._frame_task.done():
            self._frame_task.cancel()
            try:
                await self._frame_task
            except asyncio.CancelledError:
                pass
        self._frame_task = None

    async def _cleanup_browser(self) -> None:
        browser = self._active_browser
        self._active_browser = None
        self._active_agent = None
        if browser is None:
            return
        try:
            await asyncio.wait_for(browser.stop(), timeout=6.0)
        except Exception as exc:
            logger.debug("browser.stop() warning: %s", exc)
        try:
            await asyncio.wait_for(browser.kill(), timeout=4.0)
        except Exception as exc:
            logger.debug("browser.kill() warning: %s", exc)

    async def _execute_task(
        self,
        *,
        task: str,
        explicit_skills: List[str],
        referenced_notes: List[str],
        memory_context: List[str],
        recent_history: List[Dict[str, str]],
        last_image_prompt: str,
        attachments: Optional[List[Dict[str, Any]]] = None,
        google_access_token: str = "",
        max_steps: int,
    ) -> None:
        ws = self.ws
        try:
            # 0a) Multimodal fast-path when user attaches images, videos, audios, or files
            if attachments:
                await ws.emit_event(
                    AgentEvent(
                        kind="thought",
                        title="Analizando archivo",
                        detail="",
                    )
                )
                reply = await self._run_multimodal_response(
                    task=task,
                    attachments=attachments,
                    memory_context=memory_context,
                    recent_history=recent_history,
                )
                if self._stop_requested:
                    await ws.set_status("idle")
                    return
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Respuesta",
                        detail=reply or "He revisado el archivo adjunto.",
                    )
                )
                await ws.set_status("completed")
                return

            # 0a2) Google Workspace MCP fast-path (Gmail / Calendar / Drive) using per-user OAuth token
            if google_access_token.strip() and self._mentions_google_workspace(task):
                await ws.emit_event(
                    AgentEvent(
                        kind="thought",
                        title="Consultando Google",
                        detail="",
                    )
                )
                reply = await self._run_google_tools_response(
                    task=task,
                    google_access_token=google_access_token,
                    memory_context=memory_context,
                    recent_history=recent_history,
                )
                if self._stop_requested:
                    await ws.set_status("idle")
                    return
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Respuesta",
                        detail=reply,
                    )
                )
                await ws.set_status("completed")
                return

            # 0b) Smart routing: fast / deep / image_gen / image_edit / browser
            mode = await self._classify_task_mode(
                task,
                has_previous_image=bool(last_image_prompt.strip()),
            )
            if self._stop_requested:
                await ws.set_status("idle")
                return

            if mode in ("image_gen", "image_edit"):
                await ws.emit_event(
                    AgentEvent(
                        kind="thought",
                        title="Editando imagen" if mode == "image_edit" else "Creando imagen",
                        detail="",
                    )
                )
                prompt_llm = ChatOpenAI(
                    model=self.settings.nvidia_model,
                    api_key=self.settings.nvidia_api_key,
                    base_url=self.settings.nvidia_base_url,
                    temperature=0.35,
                    timeout=30.0,
                    max_retries=1,
                )
                refined_prompt = await refine_image_prompt(
                    prompt_llm,
                    task,
                    previous_prompt=last_image_prompt if mode == "image_edit" else None,
                )
                data_uri = await generate_flux_image(
                    api_key=self.settings.effective_image_api_key,
                    invoke_url=self.settings.nvidia_image_url,
                    prompt=refined_prompt,
                    width=1024,
                    height=1024,
                )
                if self._stop_requested:
                    await ws.set_status("idle")
                    return
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Imagen lista",
                        detail="Aquí tienes tu imagen." if mode == "image_gen" else "Aquí tienes la imagen editada.",
                        payload={
                            "image": data_uri,
                            "image_prompt": refined_prompt,
                        },
                    )
                )
                await ws.set_status("completed")
                return

            if mode in ("fast", "deep"):
                await ws.emit_event(
                    AgentEvent(
                        kind="thought",
                        title="Pensando" if mode == "deep" else "Respondiendo",
                        detail="",
                    )
                )
                reply_text = await self._run_direct_response(
                    task=task,
                    mode=mode,
                    memory_context=memory_context,
                    recent_history=recent_history,
                )
                if self._stop_requested:
                    await ws.set_status("idle")
                    return
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Respuesta",
                        detail=reply_text or "No pude generar una respuesta.",
                    )
                )
                await ws.set_status("completed")
                return

            # Browser mode: notify UI immediately so live status shows "Buscando…"
            await ws.emit_event(
                AgentEvent(
                    kind="browser",
                    title="Navegador · search",
                    detail=task[:200],
                )
            )

            # Fast zero-Chromium live search for non-interactive queries (prices, news, comparisons)
            if not is_interactive_browser_task(task):
                try:
                    search_reply = await fast_web_search_answer(
                        settings=self.settings,
                        task=task,
                        memory_context=memory_context,
                        recent_history=recent_history,
                    )
                    if self._stop_requested:
                        await ws.set_status("idle")
                        return
                    await ws.emit_event(
                        AgentEvent(
                            kind="final",
                            title="Respuesta",
                            detail=search_reply,
                        )
                    )
                    await ws.set_status("completed")
                    if self.push is not None:
                        await self.push.notify_all(
                            title="Búsqueda completada",
                            body=task[:110],
                        )
                    return
                except Exception as search_exc:
                    logger.warning("Fast live search warning (%s); trying Chromium.", search_exc)

            # 1) Resolve Skills (explicit + @mentions + auto-match)
            active_skills, auto_loaded = self.skills.resolve_active_skills(
                task_text=task,
                explicit_slugs=explicit_skills,
                auto_match=True,
            )
            if active_skills:
                await ws.emit_event(
                    AgentEvent(
                        kind="skill",
                        title=f"Skills activas ({len(active_skills)})",
                        detail=", ".join(f"@{s.slug}" for s in active_skills),
                        payload={
                            "skills": [s.to_info().model_dump() for s in active_skills],
                            "auto_loaded": auto_loaded,
                        },
                    )
                )

            # 2) Build Obsidian referenced notes context
            notes_ctx = self.obsidian.build_notes_context(referenced_notes)
            if referenced_notes and notes_ctx:
                await ws.emit_event(
                    AgentEvent(
                        kind="obsidian",
                        title=f"Contexto cargado ({len(referenced_notes)} notas)",
                        detail=", ".join(f"[[{n}]]" for n in referenced_notes),
                    )
                )

            # 3) Compose system prompt extension
            cookie_rule = (
                "Si aparece un banner o modal de cookies / consentimiento GDPR que tape el contenido, "
                "ciérralo inmediatamente (preferiblemente pulsando 'Rechazar' o 'Solo necesarias'; si no existe, 'Aceptar' o el botón de cerrar) antes de seguir."
                if self.settings.browser_auto_dismiss_cookies
                else ""
            )
            captcha_rule = (
                "Si una página muestra un CAPTCHA, verificación 'no soy un robot' o reto anti-bot, "
                "NO intentes resolverlo ni eludirlo; detente y repórtalo claramente al usuario con la URL afectada."
            )
            formatting_rule = (
                "FORMATO OBLIGATORIO DE RESPUESTA FINAL: "
                "Redacta siempre de forma clara, elegante y natural en español (o en el idioma del usuario). "
                "NO uses emojis, símbolos decorativos innecesarios, asteriscos sueltos, barras verticales fuera de tablas ni caracteres de relleno. "
                "Siempre que compares opciones, muestres listas de datos, precios, pasos, características o especificaciones, "
                "usa tablas Markdown bien construidas con encabezados claros y celdas concisas. "
                "Para párrafos, usa prosa limpia y directa con encabezados breves solo cuando ayuden a la lectura."
            )
            memory_rule = ""
            if memory_context:
                clean_mem = "\n".join(f"- {m.strip()}" for m in memory_context[:30] if m.strip())
                if clean_mem:
                    memory_rule = (
                        "Memoria del usuario (guardada únicamente en su dispositivo; úsala de forma natural sin mencionar que es una lista):\n"
                        + clean_mem
                    )
            prompt_parts = [
                "Eres un asistente autónomo con navegador integrado y herramientas MCP. "
                "Prioriza rapidez y eficiencia agrupando acciones independientes en un mismo paso cuando sea seguro.",
                formatting_rule,
                memory_rule,
                cookie_rule,
                captcha_rule,
                self.skills.build_system_prompt_extension(active_skills),
                self.skills.build_skills_catalog(),
            ]
            extend_system_message = "\n\n".join(p for p in prompt_parts if p)

            full_task = f"{task}\n\n{notes_ctx}" if notes_ctx else task

            # 4) Initialize primary (Gemini) LLM with automatic Nemotron fallback
            llm = self._build_browser_llm()

            # 5) Configure fast, isolated headless Chromium session for 24/7 Docker stability
            profile = self._build_fast_browser_profile()
            browser_session = BrowserSession(browser_profile=profile)
            self._active_browser = browser_session

            tools = self._build_tools()
            mcp_tool_count = len(self.mcp.list_tools())

            await ws.emit_event(
                AgentEvent(
                    kind="system",
                    title="Agente preparado",
                    detail=(
                        f"Modelo: {self.settings.nvidia_model} · "
                        f"Visión: {'ON' if self.settings.use_vision else 'OFF (DOM/texto)'} · "
                        f"MCP tools: {mcp_tool_count}"
                    ),
                )
            )

            # Step callback emitting thought + browser actions + instant frame
            async def on_new_step(browser_state: Any, model_output: Any, step_num: int) -> None:
                url = getattr(browser_state, "url", "") or ""
                if url:
                    await ws.set_status("running", url=url, step=step_num)
                else:
                    await ws.set_status("running", step=step_num)

                # Thought extraction (browser-use 0.11 puts fields directly on AgentOutput)
                thought_parts: List[str] = []
                thinking = getattr(model_output, "thinking", None)
                eval_prev = getattr(model_output, "evaluation_previous_goal", None)
                memory = getattr(model_output, "memory", None)
                next_goal = getattr(model_output, "next_goal", None)

                if thinking:
                    thought_parts.append(str(thinking))
                if eval_prev:
                    thought_parts.append(f"Evaluación: {eval_prev}")
                if next_goal:
                    thought_parts.append(f"Siguiente objetivo: {next_goal}")

                if thought_parts:
                    await ws.emit_event(
                        AgentEvent(
                            kind="thought",
                            title=f"Paso {step_num} · Razonamiento",
                            detail="\n".join(thought_parts),
                            step=step_num,
                            url=url or None,
                            payload={"memory": memory} if memory else None,
                        )
                    )

                # Actions extraction
                actions = getattr(model_output, "action", None) or []
                for act in actions:
                    dumped = _safe_dump_action(act)
                    if not dumped:
                        continue
                    action_name = next(iter(dumped.keys()), "action")
                    action_args = dumped.get(action_name)
                    # Skip duplicating custom obsidian/mcp/skill events that already emit richly
                    if action_name.startswith(("obsidian_", "mcp_", "load_skill")):
                        continue
                    detail_str = ""
                    if isinstance(action_args, dict):
                        detail_str = json.dumps(action_args, ensure_ascii=False)
                    elif action_args is not None:
                        detail_str = str(action_args)
                    await ws.emit_event(
                        AgentEvent(
                            kind="browser",
                            title=f"Navegador · {action_name}",
                            detail=detail_str[:300],
                            step=step_num,
                            url=url or None,
                            payload={"action": action_name, "params": action_args},
                        )
                    )

                if self.settings.browser_stream_screenshots:
                    await self._capture_and_emit_frame(step=step_num, force=True)

            async def should_stop() -> bool:
                return self._stop_requested

            agent = Agent(
                task=full_task,
                llm=llm,
                browser_session=browser_session,
                tools=tools,
                use_vision=self.settings.use_vision,
                extend_system_message=extend_system_message,
                register_new_step_callback=on_new_step,
                register_should_stop_callback=should_stop,
                llm_timeout=int(self.settings.llm_timeout_seconds),
                step_timeout=int(self.settings.agent_step_timeout_seconds),
                max_actions_per_step=self.settings.agent_max_actions_per_step,
                enable_planning=self.settings.agent_enable_planning,
                flash_mode=self.settings.agent_flash_mode,
                max_history_items=10,
                max_clickable_elements_length=28000,
                calculate_cost=False,
                generate_gif=False,
                use_judge=False,
            )
            self._active_agent = agent

            # Launch background screenshot pump only when live viewer streaming is enabled
            if self.settings.browser_stream_screenshots:
                self._frame_task = asyncio.create_task(self._frame_stream_loop())

            history = await agent.run(max_steps=max_steps)

            # Final frame capture before closing Chromium
            if self.settings.browser_stream_screenshots:
                await self._capture_and_emit_frame(step=self.ws.current_step, force=True)

            if self._stop_requested:
                await ws.emit_event(
                    AgentEvent(
                        kind="system",
                        title="Tarea detenida",
                        detail="La ejecución fue interrumpida por el usuario.",
                    )
                )
                await ws.set_status("idle")
                return

            final_text = ""
            if history is not None and hasattr(history, "final_result"):
                final_text = str(history.final_result() or "")
            errors = []
            if history is not None and hasattr(history, "errors"):
                errors = [str(e) for e in (history.errors() or []) if e]

            if final_text:
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Tarea completada",
                        detail=final_text,
                        step=self.ws.current_step,
                        payload={"errors": errors} if errors else None,
                    )
                )
                await ws.set_status("completed")
                if self.push is not None:
                    preview = re.sub(r"[#*`|_]+", " ", final_text)
                    preview = re.sub(r"\s+", " ", preview).strip()[:140]
                    await self.push.notify_all(
                        title="Búsqueda completada",
                        body=preview or "Tu resultado ya está listo en el chat.",
                    )
            elif errors:
                await ws.emit_event(
                    AgentEvent(
                        kind="error",
                        title="La tarea terminó con errores",
                        detail="\n".join(errors[:5]),
                        step=self.ws.current_step,
                    )
                )
                await ws.set_status("error")
                if self.push is not None:
                    await self.push.notify_all(
                        title="Búsqueda con error",
                        body="No se pudo completar la tarea web. Abre la app para verlo.",
                    )
            else:
                await ws.emit_event(
                    AgentEvent(
                        kind="final",
                        title="Ejecución finalizada",
                        detail="El agente completó los pasos sin texto de resultado final.",
                        step=self.ws.current_step,
                    )
                )
                await ws.set_status("completed")

        except asyncio.CancelledError:
            logger.info("Agent task cancelled cleanly.")
            await ws.emit_event(
                AgentEvent(
                    kind="system",
                    title="Tarea cancelada",
                    detail="La sesión del agente se ha detenido y liberado.",
                )
            )
            await ws.set_status("idle")
            raise
        except Exception as exc:
            err_lower = str(exc).lower()
            is_cdp_or_browser = any(
                tok in err_lower
                for tok in ("cdp", "connect() timed out", "devtools", "unresponsive", "browser", "playwright", "chromium", "target closed")
            )
            if is_cdp_or_browser and not self._stop_requested:
                logger.warning("Chromium CDP failed (%s); auto-falling back to fast live search.", exc)
                try:
                    fallback_reply = await fast_web_search_answer(
                        settings=self.settings,
                        task=task,
                        memory_context=memory_context,
                        recent_history=recent_history,
                    )
                    await ws.emit_event(
                        AgentEvent(
                            kind="final",
                            title="Respuesta",
                            detail=fallback_reply,
                        )
                    )
                    await ws.set_status("completed")
                    return
                except Exception as fb_exc:
                    logger.warning("Fallback live search also failed: %s", fb_exc)

            logger.exception("Agent execution failed")
            await ws.emit_event(
                AgentEvent(
                    kind="error",
                    title="Error en la ejecución del agente",
                    detail=f"{type(exc).__name__}: {exc}",
                    step=self.ws.current_step,
                )
            )
            await ws.set_status("error")
        finally:
            await self._cancel_frame_task()
            await self._cleanup_browser()
