"""Stateless per-user Google Workspace OAuth & MCP tools (Gmail, Calendar, Drive).

Zero user tokens or emails/events/files are ever stored on the server/PC.
The client PWA keeps its OAuth tokens exclusively in device-local storage and
passes the access token ephemerally per chat turn or live voice call.
"""

from __future__ import annotations

import base64
import email.message
import logging
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import httpx
from google.genai import types

logger = logging.getLogger("scout.google_mcp")

GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v3/userinfo"

GOOGLE_SCOPES = [
    "openid",
    "email",
    "profile",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/drive.readonly",
]

GOOGLE_TOOL_NAMES = {
    "gmail_listar_correos",
    "gmail_leer_correo",
    "gmail_enviar_correo",
    "calendar_listar_eventos",
    "calendar_crear_evento",
    "drive_buscar_archivos",
    "drive_leer_archivo",
}


def build_google_auth_url(
    *,
    client_id: str,
    redirect_uri: str,
    state: str,
    code_challenge: str,
) -> str:
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(GOOGLE_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    return f"{GOOGLE_AUTH_ENDPOINT}?{urllib.parse.urlencode(params)}"


async def exchange_google_code(
    *,
    client_id: str,
    client_secret: str,
    code: str,
    redirect_uri: str,
    code_verifier: str,
) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        token_resp = await client.post(
            GOOGLE_TOKEN_ENDPOINT,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "code": code,
                "redirect_uri": redirect_uri,
                "code_verifier": code_verifier,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise RuntimeError(f"Error al validar código con Google (HTTP {token_resp.status_code}).")

        tokens = token_resp.json()
        access_token = str(tokens.get("access_token") or "")
        if not access_token:
            raise RuntimeError("Google no devolvió access_token.")

        info_resp = await client.get(
            GOOGLE_USERINFO_ENDPOINT,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        info = info_resp.json() if info_resp.status_code == 200 else {}

    return {
        "access_token": access_token,
        "refresh_token": str(tokens.get("refresh_token") or ""),
        "expires_in": int(tokens.get("expires_in") or 3600),
        "email": str(info.get("email") or ""),
        "name": str(info.get("name") or ""),
        "picture": str(info.get("picture") or ""),
    }


async def refresh_google_access_token(
    *,
    client_id: str,
    client_secret: str,
    refresh_token: str,
) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            GOOGLE_TOKEN_ENDPOINT,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
    if resp.status_code != 200:
        raise RuntimeError("La sesión de Google caducó. Vuelve a conectarla en Configuración.")
    data = resp.json()
    return {
        "access_token": str(data.get("access_token") or ""),
        "expires_in": int(data.get("expires_in") or 3600),
    }


def get_google_function_declarations() -> List[types.FunctionDeclaration]:
    return [
        types.FunctionDeclaration(
            name="gmail_listar_correos",
            description="Busca o lista los correos recientes del usuario en Gmail.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(
                        type=types.Type.STRING,
                        description="Filtro estilo Gmail (ej. 'is:unread', 'from:amazon', 'factura', o vacío para últimos correos).",
                    ),
                    "max_results": types.Schema(
                        type=types.Type.INTEGER,
                        description="Cantidad máxima de correos (1 a 15). Por defecto 8.",
                    ),
                },
            ),
        ),
        types.FunctionDeclaration(
            name="gmail_leer_correo",
            description="Lee el contenido completo de un correo de Gmail dado su ID.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "message_id": types.Schema(type=types.Type.STRING, description="ID del correo."),
                },
                required=["message_id"],
            ),
        ),
        types.FunctionDeclaration(
            name="gmail_enviar_correo",
            description="Envía un correo electrónico desde la cuenta Gmail del usuario.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "to": types.Schema(type=types.Type.STRING, description="Correo destinatario."),
                    "subject": types.Schema(type=types.Type.STRING, description="Asunto."),
                    "body": types.Schema(type=types.Type.STRING, description="Cuerpo del correo en texto plano."),
                },
                required=["to", "subject", "body"],
            ),
        ),
        types.FunctionDeclaration(
            name="calendar_listar_eventos",
            description="Lista eventos próximos del calendario principal de Google Calendar del usuario.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "time_min": types.Schema(
                        type=types.Type.STRING,
                        description="Fecha/hora inicio en ISO 8601 (opcional; por defecto ahora).",
                    ),
                    "time_max": types.Schema(
                        type=types.Type.STRING,
                        description="Fecha/hora fin en ISO 8601 (opcional; por defecto dentro de 7 días).",
                    ),
                    "max_results": types.Schema(
                        type=types.Type.INTEGER,
                        description="Cantidad máxima de eventos (1 a 25).",
                    ),
                },
            ),
        ),
        types.FunctionDeclaration(
            name="calendar_crear_evento",
            description="Crea un nuevo evento en el Google Calendar principal del usuario.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "summary": types.Schema(type=types.Type.STRING, description="Título del evento."),
                    "start_iso": types.Schema(type=types.Type.STRING, description="Inicio en ISO 8601 (ej. 2026-12-21T10:00:00+01:00)."),
                    "end_iso": types.Schema(type=types.Type.STRING, description="Fin en ISO 8601 (ej. 2026-12-21T11:00:00+01:00)."),
                    "description": types.Schema(type=types.Type.STRING, description="Descripción opcional."),
                    "location": types.Schema(type=types.Type.STRING, description="Ubicación opcional."),
                },
                required=["summary", "start_iso", "end_iso"],
            ),
        ),
        types.FunctionDeclaration(
            name="drive_buscar_archivos",
            description="Busca archivos o carpetas en el Google Drive del usuario.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(
                        type=types.Type.STRING,
                        description="Texto a buscar en el nombre del archivo (o vacío para recientes).",
                    ),
                    "max_results": types.Schema(
                        type=types.Type.INTEGER,
                        description="Cantidad máxima de archivos (1 a 20).",
                    ),
                },
            ),
        ),
        types.FunctionDeclaration(
            name="drive_leer_archivo",
            description="Lee el texto de un Google Doc, Sheet (CSV) o archivo de texto en Google Drive por su ID.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "file_id": types.Schema(type=types.Type.STRING, description="ID del archivo en Google Drive."),
                },
                required=["file_id"],
            ),
        ),
    ]


def _extract_email_body(payload: Dict[str, Any]) -> str:
    body_data = (payload.get("body") or {}).get("data")
    mime_type = str(payload.get("mimeType") or "")
    if body_data and mime_type.startswith("text/plain"):
        return base64.urlsafe_b64decode(body_data + "==").decode("utf-8", errors="replace")
    for part in payload.get("parts") or []:
        text = _extract_email_body(part)
        if text:
            return text
    if body_data:
        return base64.urlsafe_b64decode(body_data + "==").decode("utf-8", errors="replace")
    return ""


async def execute_google_tool(
    *,
    access_token: str,
    name: str,
    args: Dict[str, Any],
) -> Dict[str, Any]:
    """Execute one Gmail / Calendar / Drive tool call using the user's ephemeral token."""
    if not access_token.strip():
        return {"error": "Cuenta de Google no conectada. Conéctala en Configuración."}

    headers = {"Authorization": f"Bearer {access_token.strip()}"}

    async with httpx.AsyncClient(timeout=20.0, headers=headers) as client:
        try:
            if name == "gmail_listar_correos":
                q = str(args.get("query") or "").strip()
                limit = max(1, min(15, int(args.get("max_results") or 8)))
                params: Dict[str, Any] = {"maxResults": limit}
                if q:
                    params["q"] = q
                r = await client.get(
                    "https://gmail.googleapis.com/gmail/v1/users/me/messages",
                    params=params,
                )
                if r.status_code != 200:
                    return {"error": f"Gmail HTTP {r.status_code}: {r.text[:180]}"}
                msgs = r.json().get("messages") or []
                items: List[Dict[str, str]] = []
                for m in msgs:
                    mr = await client.get(
                        f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{m['id']}",
                        params={
                            "format": "metadata",
                            "metadataHeaders": ["From", "Subject", "Date"],
                        },
                    )
                    if mr.status_code != 200:
                        continue
                    md = mr.json()
                    hdrs = {h["name"].lower(): h["value"] for h in (md.get("payload", {}).get("headers") or [])}
                    items.append(
                        {
                            "id": m["id"],
                            "from": hdrs.get("from", ""),
                            "subject": hdrs.get("subject", "(Sin asunto)"),
                            "date": hdrs.get("date", ""),
                            "snippet": str(md.get("snippet") or "")[:200],
                        }
                    )
                return {"messages": items, "count": len(items)}

            if name == "gmail_leer_correo":
                mid = str(args.get("message_id") or "").strip()
                r = await client.get(
                    f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{mid}",
                    params={"format": "full"},
                )
                if r.status_code != 200:
                    return {"error": f"Gmail HTTP {r.status_code}"}
                md = r.json()
                hdrs = {h["name"].lower(): h["value"] for h in (md.get("payload", {}).get("headers") or [])}
                body = _extract_email_body(md.get("payload") or {})[:4500]
                return {
                    "id": mid,
                    "from": hdrs.get("from", ""),
                    "to": hdrs.get("to", ""),
                    "subject": hdrs.get("subject", ""),
                    "date": hdrs.get("date", ""),
                    "body": body or md.get("snippet", ""),
                }

            if name == "gmail_enviar_correo":
                msg = email.message.EmailMessage()
                msg["To"] = str(args.get("to") or "").strip()
                msg["Subject"] = str(args.get("subject") or "").strip()
                msg.set_content(str(args.get("body") or ""))
                raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
                r = await client.post(
                    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                    json={"raw": raw},
                )
                if r.status_code not in (200, 201):
                    return {"error": f"Error enviando correo (HTTP {r.status_code}): {r.text[:180]}"}
                return {"sent": True, "id": r.json().get("id", "")}

            if name == "calendar_listar_eventos":
                now = datetime.now(timezone.utc)
                t_min = str(args.get("time_min") or now.isoformat()).strip()
                t_max = str(args.get("time_max") or (now + timedelta(days=7)).isoformat()).strip()
                limit = max(1, min(25, int(args.get("max_results") or 12)))
                r = await client.get(
                    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                    params={
                        "timeMin": t_min,
                        "timeMax": t_max,
                        "singleEvents": "true",
                        "orderBy": "startTime",
                        "maxResults": limit,
                    },
                )
                if r.status_code != 200:
                    return {"error": f"Calendar HTTP {r.status_code}: {r.text[:180]}"}
                events = []
                for ev in r.json().get("items") or []:
                    start = ev.get("start") or {}
                    end = ev.get("end") or {}
                    events.append(
                        {
                            "id": ev.get("id", ""),
                            "summary": ev.get("summary", "(Sin título)"),
                            "start": start.get("dateTime") or start.get("date") or "",
                            "end": end.get("dateTime") or end.get("date") or "",
                            "location": ev.get("location", ""),
                            "description": str(ev.get("description") or "")[:240],
                        }
                    )
                return {"events": events, "count": len(events)}

            if name == "calendar_crear_evento":
                body: Dict[str, Any] = {
                    "summary": str(args.get("summary") or "").strip(),
                    "start": {"dateTime": str(args.get("start_iso") or "").strip()},
                    "end": {"dateTime": str(args.get("end_iso") or "").strip()},
                }
                if args.get("description"):
                    body["description"] = str(args["description"])
                if args.get("location"):
                    body["location"] = str(args["location"])
                r = await client.post(
                    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                    json=body,
                )
                if r.status_code not in (200, 201):
                    return {"error": f"Error creando evento (HTTP {r.status_code}): {r.text[:180]}"}
                ev = r.json()
                return {
                    "created": True,
                    "id": ev.get("id", ""),
                    "summary": ev.get("summary", ""),
                    "link": ev.get("htmlLink", ""),
                }

            if name == "drive_buscar_archivos":
                q_text = str(args.get("query") or "").strip().replace("'", "\\'")
                limit = max(1, min(20, int(args.get("max_results") or 10)))
                drive_q = "trashed = false"
                if q_text:
                    drive_q += f" and name contains '{q_text}'"
                r = await client.get(
                    "https://www.googleapis.com/drive/v3/files",
                    params={
                        "q": drive_q,
                        "pageSize": limit,
                        "orderBy": "modifiedTime desc",
                        "fields": "files(id,name,mimeType,modifiedTime,webViewLink,size)",
                    },
                )
                if r.status_code != 200:
                    return {"error": f"Drive HTTP {r.status_code}: {r.text[:180]}"}
                return {"files": r.json().get("files") or []}

            if name == "drive_leer_archivo":
                fid = str(args.get("file_id") or "").strip()
                meta_r = await client.get(
                    f"https://www.googleapis.com/drive/v3/files/{fid}",
                    params={"fields": "id,name,mimeType"},
                )
                if meta_r.status_code != 200:
                    return {"error": f"Drive HTTP {meta_r.status_code}"}
                meta = meta_r.json()
                mime = str(meta.get("mimeType") or "")
                if mime == "application/vnd.google-apps.document":
                    tr = await client.get(
                        f"https://www.googleapis.com/drive/v3/files/{fid}/export",
                        params={"mimeType": "text/plain"},
                    )
                    return {"name": meta.get("name"), "content": tr.text[:8000]}
                if mime == "application/vnd.google-apps.spreadsheet":
                    tr = await client.get(
                        f"https://www.googleapis.com/drive/v3/files/{fid}/export",
                        params={"mimeType": "text/csv"},
                    )
                    return {"name": meta.get("name"), "content": tr.text[:8000]}
                if mime.startswith("text/") or mime == "application/json":
                    tr = await client.get(
                        f"https://www.googleapis.com/drive/v3/files/{fid}",
                        params={"alt": "media"},
                    )
                    return {"name": meta.get("name"), "content": tr.text[:8000]}
                return {
                    "name": meta.get("name"),
                    "mimeType": mime,
                    "note": "Archivo binario; puedo mostrar su nombre y tipo pero no leerlo como texto plano.",
                }

            return {"error": f"Herramienta Google desconocida: {name}"}
        except Exception as exc:
            logger.debug("Google tool %s error: %s", name, exc)
            return {"error": str(exc)}
