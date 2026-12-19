"""MCP (Model Context Protocol) client manager using the official Python SDK.

Supports both `stdio` and `SSE` transports configured via `mcp_config.json`,
auto-discovers tools, handles per-server isolation and reconnection, and
dynamically converts MCP JSON Schemas into Pydantic models for browser-use.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from contextlib import AsyncExitStack
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple, Type

from mcp import ClientSession, StdioServerParameters
from mcp.client.sse import sse_client
from mcp.client.stdio import stdio_client
from pydantic import BaseModel, Field, create_model

from .models import MCPServerStatus, MCPToolInfo

logger = logging.getLogger(__name__)


def _sanitize_identifier(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]+", "_", raw).strip("_").lower()
    if not cleaned:
        return "tool"
    if cleaned[0].isdigit():
        cleaned = f"t_{cleaned}"
    return cleaned


def _json_schema_type_to_python(prop: Dict[str, Any]) -> Any:
    """Best-effort mapping from JSON Schema property definition to Python typing."""
    jtype = prop.get("type")
    if isinstance(jtype, list):
        # Drop null to simplify Optional handling
        non_null = [t for t in jtype if t != "null"]
        jtype = non_null[0] if non_null else "string"

    if jtype == "string":
        return str
    if jtype == "integer":
        return int
    if jtype == "number":
        return float
    if jtype == "boolean":
        return bool
    if jtype == "array":
        items = prop.get("items")
        if isinstance(items, dict):
            return List[_json_schema_type_to_python(items)]  # type: ignore[valid-type]
        return List[Any]
    if jtype == "object":
        return Dict[str, Any]
    return Any


def build_pydantic_model_from_schema(model_name: str, schema: Dict[str, Any]) -> Type[BaseModel]:
    """Create a dynamic Pydantic BaseModel from an MCP tool input JSON Schema."""
    properties = schema.get("properties") if isinstance(schema, dict) else None
    if not isinstance(properties, dict) or not properties:
        return create_model(model_name)

    required = set(schema.get("required") or [])
    fields: Dict[str, Tuple[Any, Any]] = {}
    for prop_name, prop_def in properties.items():
        if not isinstance(prop_def, dict):
            prop_def = {}
        py_type = _json_schema_type_to_python(prop_def)
        desc = str(prop_def.get("description") or "")
        safe_name = prop_name
        if not safe_name.isidentifier() or safe_name.startswith("_"):
            # Skip invalid python field identifiers safely via alias
            safe_name = _sanitize_identifier(prop_name)
        if prop_name in required:
            fields[safe_name] = (py_type, Field(..., description=desc, alias=prop_name))
        else:
            default = prop_def.get("default", None)
            fields[safe_name] = (Optional[py_type], Field(default=default, description=desc, alias=prop_name))

    return create_model(model_name, **fields)  # type: ignore[call-overload]


class _MCPServerConnection:
    """Lifecycle wrapper for one MCP server running on its own AsyncExitStack."""

    def __init__(self, name: str, config: Dict[str, Any]) -> None:
        self.name = name
        self.config = config
        self.transport: Literal["stdio", "sse"] = self._detect_transport(config)
        self.target: str = self._describe_target(config, self.transport)
        self.disabled: bool = bool(config.get("disabled", False))
        self.exit_stack: Optional[AsyncExitStack] = None
        self.session: Optional[ClientSession] = None
        self.status: Literal["connected", "disconnected", "error", "disabled"] = (
            "disabled" if self.disabled else "disconnected"
        )
        self.error: Optional[str] = None
        self.tools: List[MCPToolInfo] = []
        self.last_checked: Optional[str] = None
        self._lock = asyncio.Lock()

    @staticmethod
    def _detect_transport(config: Dict[str, Any]) -> Literal["stdio", "sse"]:
        explicit = str(config.get("transport") or "").lower().strip()
        if explicit in ("sse", "http"):
            return "sse"
        if "url" in config and config["url"]:
            return "sse"
        return "stdio"

    @staticmethod
    def _describe_target(config: Dict[str, Any], transport: Literal["stdio", "sse"]) -> str:
        if transport == "sse":
            return str(config.get("url") or "")
        cmd = str(config.get("command") or "")
        args = " ".join(str(a) for a in (config.get("args") or []))
        return f"{cmd} {args}".strip()

    async def connect(self, timeout_seconds: float = 20.0) -> None:
        async with self._lock:
            self.last_checked = datetime.now(timezone.utc).isoformat()
            if self.disabled:
                self.status = "disabled"
                self.error = None
                self.tools = []
                return

            await self._close_unlocked()
            stack = AsyncExitStack()
            try:
                if self.transport == "sse":
                    url = str(self.config.get("url") or "").strip()
                    if not url:
                        raise ValueError("Falta la propiedad 'url' para servidor SSE.")
                    headers = self.config.get("headers") or None
                    read, write = await asyncio.wait_for(
                        stack.enter_async_context(
                            sse_client(url=url, headers=headers, timeout=timeout_seconds)
                        ),
                        timeout=timeout_seconds,
                    )
                else:
                    command = str(self.config.get("command") or "").strip()
                    if not command:
                        raise ValueError("Falta la propiedad 'command' para servidor stdio.")
                    args = [str(a) for a in (self.config.get("args") or [])]
                    raw_env = self.config.get("env") or {}
                    merged_env = dict(os.environ)
                    for k, v in raw_env.items():
                        # Support ${ENV_VAR} expansion from host env
                        sval = str(v)
                        if sval.startswith("${") and sval.endswith("}"):
                            env_key = sval[2:-1]
                            sval = os.environ.get(env_key, "")
                        merged_env[str(k)] = sval

                    params = StdioServerParameters(command=command, args=args, env=merged_env)
                    read, write = await asyncio.wait_for(
                        stack.enter_async_context(stdio_client(params)),
                        timeout=timeout_seconds,
                    )

                session = await stack.enter_async_context(ClientSession(read, write))
                await asyncio.wait_for(session.initialize(), timeout=timeout_seconds)

                tools_response = await asyncio.wait_for(session.list_tools(), timeout=timeout_seconds)
                discovered: List[MCPToolInfo] = []
                for tool in getattr(tools_response, "tools", []) or []:
                    schema = getattr(tool, "input_schema", None)
                    if schema is None:
                        schema = getattr(tool, "inputSchema", None)
                    if hasattr(schema, "model_dump"):
                        schema = schema.model_dump()
                    if not isinstance(schema, dict):
                        schema = {"type": "object", "properties": {}}
                    registered = f"mcp_{_sanitize_identifier(self.name)}_{_sanitize_identifier(tool.name)}"
                    discovered.append(
                        MCPToolInfo(
                            server_name=self.name,
                            tool_name=tool.name,
                            registered_name=registered,
                            description=str(getattr(tool, "description", "") or ""),
                            input_schema=schema,
                        )
                    )

                self.exit_stack = stack
                self.session = session
                self.tools = discovered
                self.status = "connected"
                self.error = None
                logger.info("MCP server '%s' connected with %d tools.", self.name, len(discovered))
            except Exception as exc:
                self.status = "error"
                self.error = f"{type(exc).__name__}: {exc}"
                self.tools = []
                logger.warning("MCP server '%s' connection failed: %s", self.name, self.error)
                try:
                    await stack.aclose()
                except Exception:
                    pass

    async def _close_unlocked(self) -> None:
        self.session = None
        if self.exit_stack is not None:
            try:
                await self.exit_stack.aclose()
            except Exception as exc:
                logger.debug("Ignoring MCP close error for '%s': %s", self.name, exc)
            finally:
                self.exit_stack = None
        if not self.disabled:
            self.status = "disconnected"

    async def close(self) -> None:
        async with self._lock:
            await self._close_unlocked()

    async def call_tool(
        self,
        tool_name: str,
        arguments: Dict[str, Any],
        timeout_seconds: float = 45.0,
    ) -> str:
        # Auto-reconnect once if disconnected
        if self.session is None or self.status != "connected":
            await self.connect(timeout_seconds=min(20.0, timeout_seconds))
        if self.session is None or self.status != "connected":
            raise RuntimeError(f"Servidor MCP '{self.name}' no conectado: {self.error or 'sin sesión'}")

        try:
            result = await asyncio.wait_for(
                self.session.call_tool(tool_name, arguments=arguments),
                timeout=timeout_seconds,
            )
        except Exception as exc:
            # Attempt a single reconnect & retry on transport break
            logger.warning("MCP tool call '%s.%s' failed (%s). Reconnecting once...", self.name, tool_name, exc)
            await self.connect(timeout_seconds=20.0)
            if self.session is None or self.status != "connected":
                raise RuntimeError(f"Fallo al llamar '{self.name}.{tool_name}': {exc}") from exc
            result = await asyncio.wait_for(
                self.session.call_tool(tool_name, arguments=arguments),
                timeout=timeout_seconds,
            )

        return _format_call_tool_result(result)

    def to_status(self) -> MCPServerStatus:
        return MCPServerStatus(
            name=self.name,
            transport=self.transport,
            target=self.target,
            status=self.status,
            error=self.error,
            tools_count=len(self.tools),
            tools=self.tools,
            last_checked=self.last_checked,
        )


def _format_call_tool_result(result: Any) -> str:
    parts: List[str] = []
    content = getattr(result, "content", None) or []
    for block in content:
        text = getattr(block, "text", None)
        if text is not None:
            parts.append(str(text))
        elif isinstance(block, dict) and "text" in block:
            parts.append(str(block["text"]))
        else:
            btype = getattr(block, "type", type(block).__name__)
            parts.append(f"[{btype}]")

    structured = getattr(result, "structured_content", None)
    if structured and not parts:
        try:
            parts.append(json.dumps(structured, ensure_ascii=False, indent=2))
        except Exception:
            parts.append(str(structured))

    is_error = bool(getattr(result, "is_error", False) or getattr(result, "isError", False))
    joined = "\n".join(parts).strip() or "(sin salida)"
    if is_error:
        return f"ERROR MCP: {joined}"
    return joined


class MCPService:
    """Manages multiple MCP server connections loaded from mcp_config.json."""

    def __init__(self, config_path: Path, tool_timeout_seconds: float = 45.0) -> None:
        self.config_path = config_path.resolve()
        self.tool_timeout_seconds = tool_timeout_seconds
        self._servers: Dict[str, _MCPServerConnection] = {}
        self._config_exists = False
        self._config_error: Optional[str] = None
        self._reload_lock = asyncio.Lock()

    def set_config_path(self, config_path: Path) -> None:
        self.config_path = config_path.resolve()

    def _read_config(self) -> Dict[str, Dict[str, Any]]:
        self._config_error = None
        if not self.config_path.exists():
            self._config_exists = False
            return {}
        self._config_exists = True
        try:
            data = json.loads(self.config_path.read_text(encoding="utf-8"))
        except Exception as exc:
            self._config_error = f"Error al parsear {self.config_path.name}: {exc}"
            logger.error(self._config_error)
            return {}

        servers = data.get("mcpServers") or data.get("servers") or {}
        if not isinstance(servers, dict):
            self._config_error = "La clave 'mcpServers' en mcp_config.json debe ser un objeto."
            return {}
        return {str(name): cfg for name, cfg in servers.items() if isinstance(cfg, dict)}

    async def reload_and_connect(self) -> List[MCPServerStatus]:
        async with self._reload_lock:
            await self.shutdown()
            server_configs = self._read_config()
            self._servers = {
                name: _MCPServerConnection(name, cfg) for name, cfg in server_configs.items()
            }
            if self._servers:
                await asyncio.gather(
                    *(conn.connect(timeout_seconds=20.0) for conn in self._servers.values()),
                    return_exceptions=True,
                )
            return self.get_servers_status()

    async def shutdown(self) -> None:
        if not self._servers:
            return
        await asyncio.gather(
            *(conn.close() for conn in self._servers.values()),
            return_exceptions=True,
        )
        self._servers.clear()

    def get_servers_status(self) -> List[MCPServerStatus]:
        return [conn.to_status() for conn in self._servers.values()]

    def list_tools(self) -> List[MCPToolInfo]:
        tools: List[MCPToolInfo] = []
        for conn in self._servers.values():
            if conn.status == "connected":
                tools.extend(conn.tools)
        return tools

    def status_summary(self) -> Dict[str, Any]:
        servers = self.get_servers_status()
        connected = sum(1 for s in servers if s.status == "connected")
        total_tools = sum(s.tools_count for s in servers if s.status == "connected")
        return {
            "config_path": str(self.config_path),
            "config_exists": self._config_exists,
            "config_error": self._config_error,
            "server_count": len(servers),
            "connected_count": connected,
            "total_tools": total_tools,
            "servers": [s.model_dump() for s in servers],
        }

    async def call_tool(
        self,
        server_name: str,
        tool_name: str,
        arguments: Dict[str, Any],
    ) -> str:
        conn = self._servers.get(server_name)
        if conn is None:
            raise KeyError(f"Servidor MCP desconocido: '{server_name}'")
        return await conn.call_tool(tool_name, arguments, timeout_seconds=self.tool_timeout_seconds)
