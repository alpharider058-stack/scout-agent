"""FastAPI entrypoint for Scout Autonomous Agent."""

from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from langchain_openai import ChatOpenAI

from .agent_service import AgentService
from .config import get_settings, reload_settings
from .google_mcp_service import (
    build_google_auth_url,
    exchange_google_code,
    refresh_google_access_token,
)
from .live_service import handle_gemini_live_ws
from .mcp_service import MCPService
from .models import (
    AgentEvent,
    CallSummaryRequest,
    GoogleOAuthExchangeRequest,
    GoogleOAuthRefreshRequest,
    GoogleOAuthUrlRequest,
    MemoryExtractRequest,
    RunTaskRequest,
    SystemStatusResponse,
)
from .obsidian_service import ObsidianService
from .push_service import PushService
from .skills_service import SkillsService
from .ws_manager import WebSocketManager

settings = get_settings()
logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("scout.api")

ws_manager = WebSocketManager()
obsidian_service = ObsidianService(settings.resolved_vault_path)
skills_service = SkillsService(
    local_skills_dir=settings.resolved_skills_dir,
    obsidian_skills_dir=settings.resolved_obsidian_skills_dir,
)
mcp_service = MCPService(
    config_path=settings.resolved_mcp_config_path,
    tool_timeout_seconds=settings.mcp_tool_timeout_seconds,
)
push_service = PushService(
    public_key=settings.vapid_public_key,
    private_key=settings.vapid_private_key,
    subject=settings.vapid_subject,
)
agent_service = AgentService(
    settings=settings,
    ws_manager=ws_manager,
    obsidian=obsidian_service,
    skills=skills_service,
    mcp=mcp_service,
    push=push_service,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Scout Autonomous Agent API...")
    skills_service.reload()
    try:
        await mcp_service.reload_and_connect()
    except Exception as exc:
        logger.warning("Initial MCP discovery encountered an error: %s", exc)
    yield
    logger.info("Shutting down Scout Autonomous Agent API...")
    await agent_service.shutdown()
    await mcp_service.shutdown()
    await ws_manager.close_all()


app = FastAPI(
    title="Scout — Agente Autónomo",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _build_status() -> SystemStatusResponse:
    cfg = get_settings()
    return SystemStatusResponse(
        agent_status=ws_manager.status,
        current_url=ws_manager.current_url,
        current_task=ws_manager.current_task,
        current_step=ws_manager.current_step,
        nvidia={
            "configured": cfg.nvidia_key_configured,
            "masked_key": cfg.masked_nvidia_key,
            "base_url": cfg.nvidia_base_url,
            "model": cfg.nvidia_model,
            "use_vision": cfg.use_vision,
        },
        obsidian=obsidian_service.status(),
        skills={
            "dir": str(cfg.resolved_skills_dir),
            "obsidian_subfolder": cfg.obsidian_skills_subfolder,
            "count": len(skills_service.list_skills()),
            "items": [s.model_dump() for s in skills_service.list_skills()],
        },
        mcp=mcp_service.status_summary(),
        browser={
            "headless": cfg.browser_headless,
            "viewport_width": cfg.browser_viewport_width,
            "viewport_height": cfg.browser_viewport_height,
        },
    )


# --- Health & Status ---

@app.api_route("/api/health", methods=["GET", "HEAD"])
async def health():
    return {"ok": True, "status": ws_manager.status}


@app.get("/api/status", response_model=SystemStatusResponse)
async def get_status():
    return _build_status()


# --- Agent Control ---

@app.post("/api/agent/run")
async def run_agent(request: RunTaskRequest):
    if not request.task.strip() and not request.attachments:
        raise HTTPException(status_code=400, detail="Escribe un mensaje o adjunta un archivo.")
    try:
        return await agent_service.start_task(
            task=request.task.strip(),
            active_skills=request.active_skills,
            referenced_notes=request.referenced_notes,
            memory_context=request.memory_context,
            recent_history=request.recent_history,
            last_image_prompt=request.last_image_prompt,
            attachments=[a.model_dump() for a in request.attachments],
            google_access_token=request.google_access_token,
            max_steps=request.max_steps,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


# --- Stateless Call Summary & Client-Side Memory Extraction (zero PC storage) ---

def _get_fast_llm():
    cfg = get_settings()
    if not cfg.nvidia_key_configured:
        return None
    return ChatOpenAI(
        model=cfg.nvidia_model,
        api_key=cfg.nvidia_api_key,
        base_url=cfg.nvidia_base_url,
        temperature=0.2,
        timeout=30.0,
        max_retries=1,
    )


@app.post("/api/live/summarize")
async def summarize_live_call(request: CallSummaryRequest):
    lines = [
        f"{'Usuario' if item.get('role') == 'user' else request.assistant_name}: {item.get('text', '').strip()}"
        for item in request.transcript
        if item.get("text", "").strip()
    ]
    if len(lines) < 2:
        return {"summary": ""}

    llm = _get_fast_llm()
    if llm is None:
        return {"summary": ""}

    convo = "\n".join(lines[-80:])
    prompt = (
        "Resume esta llamada de voz en español de forma muy clara y compacta. "
        "Empieza con el título 'Resumen de llamada' en negrita y debajo 2 a 5 puntos clave en viñetas simples. "
        "Si hubo datos comparativos, usa una tabla Markdown limpia. "
        "NO uses emojis ni símbolos decorativos.\n\n"
        f"Conversación:\n{convo}"
    )
    try:
        resp = await llm.ainvoke(prompt)
        text = resp.content if isinstance(resp.content, str) else str(resp.content)
        return {"summary": text.strip()}
    except Exception as exc:
        logger.warning("Call summary failed: %s", exc)
        return {"summary": ""}


@app.post("/api/memory/extract")
async def extract_client_memory(request: MemoryExtractRequest):
    """Extract durable user preferences/facts without storing anything on the server."""
    llm = _get_fast_llm()
    if llm is None:
        return {"facts": []}

    existing = "\n".join(f"- {m}" for m in request.existing_memories[:30]) or "(ninguna)"
    prompt = (
        "Analiza el mensaje del usuario y extrae SOLO datos duraderos útiles para recordar en futuras "
        "conversaciones (nombre, gustos, proyectos, ciudad, idioma, preferencias). "
        "Si no hay ningún dato personal duradero nuevo (por ejemplo 'hola', 'qué hora es'), devuelve []. "
        "NO repitas datos que ya estén en la memoria existente. "
        "Responde ÚNICAMENTE con un JSON válido: {\"facts\": [\"dato breve 1\", ...]}.\n\n"
        f"Memoria existente:\n{existing}\n\n"
        f"Mensaje del usuario:\n{request.user_message}"
    )
    try:
        resp = await llm.ainvoke(prompt)
        raw = resp.content if isinstance(resp.content, str) else str(resp.content)
        start = raw.find("{")
        end = raw.rfind("}")
        if start != -1 and end > start:
            parsed = json.loads(raw[start : end + 1])
            facts = parsed.get("facts")
            if isinstance(facts, list):
                clean = [str(f).strip()[:200] for f in facts if str(f).strip()]
                return {"facts": clean[:3]}
    except Exception as exc:
        logger.debug("Memory extraction skipped: %s", exc)
    return {"facts": []}


@app.post("/api/agent/stop")
async def stop_agent():
    return await agent_service.stop_task()


@app.post("/api/agent/clear")
async def clear_session():
    return await agent_service.clear_session()


# --- Stateless per-user Google Workspace OAuth (zero server token storage) ---

@app.get("/api/oauth/google/status")
async def google_oauth_status():
    cfg = get_settings()
    return {"configured": cfg.google_oauth_configured}


@app.post("/api/oauth/google/url")
async def google_oauth_url(request: GoogleOAuthUrlRequest):
    cfg = get_settings()
    if not cfg.google_oauth_configured:
        raise HTTPException(
            status_code=503,
            detail="Faltan GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en el servidor.",
        )
    redirect_uri = (cfg.google_oauth_redirect_uri or request.redirect_uri).strip()
    url = build_google_auth_url(
        client_id=cfg.google_oauth_client_id.strip(),
        redirect_uri=redirect_uri,
        state=request.state,
        code_challenge=request.code_challenge,
    )
    return {"url": url, "redirect_uri": redirect_uri}


@app.post("/api/oauth/google/exchange")
async def google_oauth_exchange(request: GoogleOAuthExchangeRequest):
    cfg = get_settings()
    if not cfg.google_oauth_configured:
        raise HTTPException(
            status_code=503,
            detail="Faltan GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en el servidor.",
        )
    redirect_uri = (cfg.google_oauth_redirect_uri or request.redirect_uri).strip()
    try:
        tokens = await exchange_google_code(
            client_id=cfg.google_oauth_client_id.strip(),
            client_secret=cfg.google_oauth_client_secret.strip(),
            code=request.code,
            redirect_uri=redirect_uri,
            code_verifier=request.code_verifier,
        )
        return tokens
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/oauth/google/refresh")
async def google_oauth_refresh(request: GoogleOAuthRefreshRequest):
    cfg = get_settings()
    if not cfg.google_oauth_configured:
        raise HTTPException(
            status_code=503,
            detail="Faltan GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en el servidor.",
        )
    try:
        return await refresh_google_access_token(
            client_id=cfg.google_oauth_client_id.strip(),
            client_secret=cfg.google_oauth_client_secret.strip(),
            refresh_token=request.refresh_token,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


# --- Skills ---

@app.get("/api/skills")
async def list_skills():
    return {"skills": [s.model_dump() for s in skills_service.list_skills()]}


@app.post("/api/skills/reload")
async def reload_skills():
    cfg = reload_settings()
    skills_service.configure(
        local_skills_dir=cfg.resolved_skills_dir,
        obsidian_skills_dir=cfg.resolved_obsidian_skills_dir,
    )
    items = skills_service.list_skills()
    await ws_manager.emit_event(
        AgentEvent(
            kind="skill",
            title=f"Skills recargadas ({len(items)})",
            detail=", ".join(f"@{s.slug}" for s in items) or "ninguna detectada",
        )
    )
    return {"skills": [s.model_dump() for s in items]}


# --- Obsidian Vault ---

@app.get("/api/obsidian/notes")
async def list_obsidian_notes(limit: int = Query(default=100, ge=1, le=500)):
    return {
        "status": obsidian_service.status(),
        "notes": [n.model_dump() for n in obsidian_service.list_notes(limit=limit)],
    }


@app.get("/api/obsidian/search")
async def search_obsidian_notes(
    q: str = Query(default=""),
    tag: str = Query(default=""),
    limit: int = Query(default=20, ge=1, le=100),
):
    results = obsidian_service.search_notes(query=q, tag=tag, limit=limit)
    return {"notes": [n.model_dump() for n in results]}


@app.get("/api/obsidian/notes/{note_name:path}")
async def read_obsidian_note(note_name: str):
    detail = obsidian_service.read_note(note_name)
    if detail is None:
        raise HTTPException(status_code=404, detail=f"Nota '{note_name}' no encontrada en el Vault.")
    return detail.model_dump()


# --- MCP Servers ---

@app.get("/api/mcp/servers")
async def list_mcp_servers():
    return mcp_service.status_summary()


@app.post("/api/mcp/reload")
async def reload_mcp_servers():
    if agent_service.is_running:
        raise HTTPException(
            status_code=409,
            detail="Detén la tarea en ejecución antes de recargar los servidores MCP.",
        )
    cfg = reload_settings()
    mcp_service.set_config_path(cfg.resolved_mcp_config_path)
    await mcp_service.reload_and_connect()
    summary = mcp_service.status_summary()
    await ws_manager.emit_event(
        AgentEvent(
            kind="mcp",
            title="Servidores MCP recargados",
            detail=f"{summary['connected_count']}/{summary['server_count']} conectados · {summary['total_tools']} herramientas",
        )
    )
    return summary


# --- Web Push Notifications ---

@app.get("/api/push/public-key")
async def get_push_public_key():
    return {
        "public_key": push_service.public_key_b64,
        "subscriptions": push_service.subscription_count,
    }


@app.post("/api/push/subscribe")
async def subscribe_push(subscription: dict):
    ok = push_service.subscribe(subscription)
    if not ok:
        raise HTTPException(status_code=400, detail="Suscripción push inválida.")
    return {"ok": True, "subscriptions": push_service.subscription_count}


@app.post("/api/push/unsubscribe")
async def unsubscribe_push(payload: dict):
    endpoint = str(payload.get("endpoint") or "")
    push_service.unsubscribe(endpoint)
    return {"ok": True, "subscriptions": push_service.subscription_count}


# --- WebSocket Stream ---

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)


@app.websocket("/ws/live")
async def live_voice_endpoint(
    websocket: WebSocket,
    name: str = Query(default="Scout"),
    voice: str = Query(default="Aoede"),
):
    await handle_gemini_live_ws(
        websocket,
        agent_service=agent_service,
        assistant_name=name,
        voice=voice,
    )


# --- Production Static Frontend Serving ---

_static_dir = Path(settings.static_dir)
if _static_dir.exists() and (_static_dir / "index.html").exists():
    assets_dir = _static_dir / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "ws":
            raise HTTPException(status_code=404, detail="No encontrado")
        candidate: Optional[Path] = None
        if full_path:
            resolved = (_static_dir / full_path).resolve()
            try:
                resolved.relative_to(_static_dir.resolve())
                if resolved.is_file():
                    candidate = resolved
            except ValueError:
                candidate = None
        return FileResponse(str(candidate or (_static_dir / "index.html")))
