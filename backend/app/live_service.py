"""Gemini 4 Live bidirectional audio + video + web-tool WebSocket bridge.

Zero personal data is stored on disk — memory items are provided ephemerally
by the client PWA from device-local storage.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
from typing import TYPE_CHECKING, List, Optional

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from .config import get_settings
from .google_mcp_service import (
    GOOGLE_TOOL_NAMES,
    execute_google_tool,
    get_google_function_declarations,
)

if TYPE_CHECKING:
    from .agent_service import AgentService

logger = logging.getLogger("scout.live")

ALLOWED_VOICES = {"Aoede", "Charon", "Kore", "Puck"}


async def handle_gemini_live_ws(
    websocket: WebSocket,
    *,
    agent_service: "AgentService",
    assistant_name: str = "Scout",
    voice: str = "Aoede",
) -> None:
    """Bridge browser audio/video WebSocket <-> Gemini 4 Live with browser-use tool calling."""
    await websocket.accept()
    cfg = get_settings()

    if not cfg.gemini_key_configured:
        await websocket.send_json(
            {
                "type": "error",
                "message": "GEMINI_API_KEY no está configurada en .env.",
            }
        )
        await websocket.close(code=1008)
        return

    safe_name = (assistant_name or "Scout").strip()[:24] or "Scout"
    safe_voice = voice if voice in ALLOWED_VOICES else "Aoede"

    # Wait briefly for an optional {"type": "init", "memory": [...], "history": [...], "voice_owner_name": "...", "google_access_token": "..."} packet from the PWA
    memory_items: List[str] = []
    chat_history: List[dict] = []
    voice_owner_name = ""
    google_access_token = ""
    try:
        raw_init = await asyncio.wait_for(websocket.receive(), timeout=0.6)
        if raw_init.get("type") == "websocket.disconnect":
            return
        if raw_init.get("text"):
            parsed = json.loads(raw_init["text"])
            if parsed.get("type") == "init":
                if isinstance(parsed.get("memory"), list):
                    memory_items = [str(m).strip()[:240] for m in parsed["memory"][:30] if str(m).strip()]
                if isinstance(parsed.get("history"), list):
                    chat_history = [
                        item for item in parsed["history"][-20:]
                        if isinstance(item, dict) and str(item.get("content", "")).strip()
                    ]
                if parsed.get("voice") in ALLOWED_VOICES:
                    safe_voice = parsed["voice"]
                if isinstance(parsed.get("name"), str) and parsed["name"].strip():
                    safe_name = parsed["name"].strip()[:24]
                if isinstance(parsed.get("voice_owner_name"), str) and parsed["voice_owner_name"].strip():
                    voice_owner_name = parsed["voice_owner_name"].strip()[:28]
                if isinstance(parsed.get("google_access_token"), str) and parsed["google_access_token"].strip():
                    google_access_token = parsed["google_access_token"].strip()
    except asyncio.TimeoutError:
        pass
    except Exception:
        pass

    speaker_block = ""
    if voice_owner_name:
        speaker_block = (
            f"\n\nReconocimiento de voz activo: el propietario registrado en este dispositivo se llama {voice_owner_name}. "
            f"Cuando detectemos su voz (recibirás un aviso de voz reconocida o al iniciar), dirígete a esa persona siempre "
            f"llamándola {voice_owner_name} de forma natural. Si te avisamos que habla otra voz no reconocida, no asumas que es {voice_owner_name}."
        )

    memory_block = ""
    if memory_items:
        joined = "\n".join(f"- {item}" for item in memory_items)
        memory_block = (
            "\n\nRecuerdos y preferencias del usuario (guardados solo en su móvil):\n"
            + joined
            + "\nÚsalos de forma natural cuando sean relevantes."
        )

    history_block = ""
    if chat_history:
        lines = []
        for item in chat_history[-16:]:
            who = "Usuario" if item.get("role") == "user" else safe_name
            text = str(item.get("content") or "").strip()[:360]
            if text:
                lines.append(f"- {who}: {text}")
        if lines:
            history_block = (
                "\n\nHistorial reciente del chat con el usuario (úsalos para recordar todo lo hablado antes):\n"
                + "\n".join(lines)
            )

    tool_declarations = [
        types.FunctionDeclaration(
            name="buscar_en_la_web",
            description=(
                "Usa el navegador autónomo para buscar información actualizada en Internet, "
                "comparar precios, vuelos, noticias o consultar páginas web reales. "
                "Úsala siempre que el usuario pida buscar algo en la web o datos actuales."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "tarea": types.Schema(
                        type=types.Type.STRING,
                        description="Descripción clara y completa de lo que debe buscar en la web.",
                    )
                },
                required=["tarea"],
            ),
        )
    ]
    google_block = ""
    if google_access_token:
        tool_declarations.extend(get_google_function_declarations())
        google_block = (
            "\n\nTienes acceso a las cuentas de Google del usuario (Gmail, Google Calendar y Google Drive). "
            "Cuando pregunte por sus correos, agenda, reuniones o archivos de Drive, usa las herramientas correspondientes "
            "y resúmeselo de viva voz de forma breve."
        )

    web_tool = types.Tool(function_declarations=tool_declarations)

    client = genai.Client(api_key=cfg.gemini_api_key.strip())
    live_config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=safe_voice)
            )
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        tools=[web_tool],
        system_instruction=types.Content(
            parts=[
                types.Part.from_text(
                    text=(
                        f"Te llamas {safe_name}. Estás en una llamada de voz en tiempo real con el usuario. "
                        "Habla siempre en español de forma natural, cercana, clara y concisa (frases cortas). "
                        "Si el usuario comparte su pantalla o cámara, describe o ayuda sobre lo que ves con naturalidad. "
                        "Si te pide buscar en Internet, precios, vuelos o datos actualizados, llama a buscar_en_la_web "
                        "y luego cuéntale lo más importante de viva voz de forma breve (el resultado completo con tabla "
                        "se mostrará automáticamente en el chat). "
                        "No uses markdown, emojis ni símbolos al hablar."
                        + speaker_block
                        + google_block
                        + memory_block
                        + history_block
                    )
                )
            ]
        ),
    )

    stop_event = asyncio.Event()
    upstream_task: Optional[asyncio.Task[None]] = None
    downstream_task: Optional[asyncio.Task[None]] = None
    tool_tasks: List[asyncio.Task[None]] = []

    try:
        async with client.aio.live.connect(model=cfg.gemini_live_model, config=live_config) as session:
            await websocket.send_json(
                {
                    "type": "ready",
                    "model": cfg.gemini_live_model,
                    "name": safe_name,
                    "voice": safe_voice,
                }
            )
            logger.info(
                "Gemini Live call connected (%s, assistant=%s, voice=%s, mem=%d)",
                cfg.gemini_live_model,
                safe_name,
                safe_voice,
                len(memory_items),
            )

            async def handle_tool_call(call_id: str, fn_name: str, args: dict) -> None:
                if fn_name in GOOGLE_TOOL_NAMES:
                    result_obj = await execute_google_tool(
                        access_token=google_access_token,
                        name=fn_name,
                        args=args if isinstance(args, dict) else {},
                    )
                    if not stop_event.is_set():
                        await session.send_tool_response(
                            function_responses=types.FunctionResponse(
                                id=call_id,
                                name=fn_name,
                                response=result_obj,
                            )
                        )
                    return

                if fn_name != "buscar_en_la_web":
                    await session.send_tool_response(
                        function_responses=types.FunctionResponse(
                            id=call_id,
                            name=fn_name,
                            response={"result": "Herramienta no disponible."},
                        )
                    )
                    return

                task_text = str(args.get("tarea") or "").strip()
                if not task_text:
                    await session.send_tool_response(
                        function_responses=types.FunctionResponse(
                            id=call_id,
                            name=fn_name,
                            response={"result": "Falta la descripción de búsqueda."},
                        )
                    )
                    return

                try:
                    await websocket.send_json(
                        {"type": "tool_status", "status": "searching", "task": task_text}
                    )
                except Exception:
                    pass

                result_md = await agent_service.run_web_tool_task(
                    task=task_text,
                    memory_context=memory_items,
                    max_steps=12,
                )

                try:
                    await websocket.send_json(
                        {
                            "type": "web_result",
                            "task": task_text,
                            "result": result_md,
                        }
                    )
                    await websocket.send_json(
                        {"type": "tool_status", "status": "done", "task": task_text}
                    )
                except Exception:
                    pass

                # Send concise result back to Gemini so it speaks it clearly
                spoken_summary = result_md[:2400]
                if not stop_event.is_set():
                    await session.send_tool_response(
                        function_responses=types.FunctionResponse(
                            id=call_id,
                            name=fn_name,
                            response={"result": spoken_summary},
                        )
                    )

            async def pump_browser_to_gemini() -> None:
                try:
                    while not stop_event.is_set():
                        message = await websocket.receive()
                        if message.get("type") == "websocket.disconnect":
                            break

                        raw_bytes = message.get("bytes")
                        if raw_bytes:
                            await session.send_realtime_input(
                                audio=types.Blob(data=raw_bytes, mime_type="audio/pcm;rate=16000")
                            )
                            continue

                        text_payload = message.get("text")
                        if not text_payload:
                            continue
                        try:
                            data = json.loads(text_payload)
                        except json.JSONDecodeError:
                            continue

                        msg_type = data.get("type")
                        if msg_type == "audio" and data.get("data"):
                            pcm = base64.b64decode(data["data"])
                            await session.send_realtime_input(
                                audio=types.Blob(data=pcm, mime_type="audio/pcm;rate=16000")
                            )
                        elif msg_type == "video" and data.get("data"):
                            jpeg = base64.b64decode(data["data"])
                            await session.send_realtime_input(
                                video=types.Blob(data=jpeg, mime_type="image/jpeg")
                            )
                        elif msg_type == "text" and data.get("text"):
                            await session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[types.Part.from_text(text=str(data["text"]))],
                                ),
                                turn_complete=True,
                            )
                        elif msg_type == "speaker":
                            spk_name = str(data.get("name") or "").strip()[:28]
                            matched = bool(data.get("matched"))
                            if matched and spk_name:
                                note = f"[Sistema de voz: se ha reconocido la voz de {spk_name}. A partir de ahora dirígete a quien habla como {spk_name}.]"
                            else:
                                note = "[Sistema de voz: la voz actual no coincide con el perfil registrado; no asumas el nombre del propietario.]"
                            await session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[types.Part.from_text(text=note)],
                                ),
                                turn_complete=False,
                            )
                        elif msg_type == "end":
                            break
                except WebSocketDisconnect:
                    pass
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    logger.debug("Live upstream ended: %s", exc)
                finally:
                    stop_event.set()

            async def pump_gemini_to_browser() -> None:
                try:
                    while not stop_event.is_set():
                        async for response in session.receive():
                            if stop_event.is_set():
                                break

                            # Handle tool calls (web search via browser-use)
                            tc = getattr(response, "tool_call", None)
                            if tc and getattr(tc, "function_calls", None):
                                for fc in tc.function_calls:
                                    t = asyncio.create_task(
                                        handle_tool_call(
                                            getattr(fc, "id", "") or "",
                                            getattr(fc, "name", "") or "",
                                            dict(getattr(fc, "args", None) or {}),
                                        )
                                    )
                                    tool_tasks.append(t)

                            sc = getattr(response, "server_content", None)
                            if not sc:
                                continue

                            if getattr(sc, "interrupted", False):
                                await websocket.send_json({"type": "interrupted"})

                            mt = getattr(sc, "model_turn", None)
                            if mt and getattr(mt, "parts", None):
                                for part in mt.parts:
                                    inline = getattr(part, "inline_data", None)
                                    if inline and getattr(inline, "data", None):
                                        b64 = base64.b64encode(inline.data).decode("ascii")
                                        await websocket.send_json(
                                            {
                                                "type": "audio",
                                                "data": b64,
                                                "sample_rate": 24000,
                                            }
                                        )

                            in_tx = getattr(sc, "input_transcription", None)
                            if in_tx and getattr(in_tx, "text", None):
                                await websocket.send_json(
                                    {
                                        "type": "transcript",
                                        "role": "user",
                                        "text": in_tx.text,
                                    }
                                )

                            out_tx = getattr(sc, "output_transcription", None)
                            if out_tx and getattr(out_tx, "text", None):
                                await websocket.send_json(
                                    {
                                        "type": "transcript",
                                        "role": "model",
                                        "text": out_tx.text,
                                    }
                                )

                            if getattr(sc, "turn_complete", False):
                                await websocket.send_json({"type": "turn_complete"})
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    if not stop_event.is_set():
                        logger.warning("Live downstream error: %s", exc)
                        try:
                            await websocket.send_json(
                                {
                                    "type": "error",
                                    "message": f"Error de voz: {exc}",
                                }
                            )
                        except Exception:
                            pass
                finally:
                    stop_event.set()

            upstream_task = asyncio.create_task(pump_browser_to_gemini())
            downstream_task = asyncio.create_task(pump_gemini_to_browser())
            await stop_event.wait()

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("Gemini Live connection failed: %s", exc)
        try:
            await websocket.send_json(
                {
                    "type": "error",
                    "message": f"No se pudo conectar con Gemini Live: {exc}",
                }
            )
        except Exception:
            pass
    finally:
        stop_event.set()
        for task in [upstream_task, downstream_task, *tool_tasks]:
            if task is not None and not task.done():
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
        try:
            await websocket.close()
        except Exception:
            pass
        logger.info("Gemini Live call closed.")
