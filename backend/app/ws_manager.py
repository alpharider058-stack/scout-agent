"""WebSocket connection manager with event history and live frame cache."""

from __future__ import annotations

import asyncio
import logging
from collections import deque
from typing import Any, Deque, Dict, List, Optional, Set

from fastapi import WebSocket

from .models import AgentEvent, AgentStatus, BrowserFrame

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Broadcasts agent status, timeline events, and browser frames to clients."""

    def __init__(self, max_events: int = 400) -> None:
        self._connections: Set[WebSocket] = set()
        self._lock = asyncio.Lock()
        self._events: Deque[Dict[str, Any]] = deque(maxlen=max_events)
        self._last_frame: Optional[Dict[str, Any]] = None
        self._status: AgentStatus = "idle"
        self._current_url: str = ""
        self._current_task: str = ""
        self._current_step: int = 0

    @property
    def status(self) -> AgentStatus:
        return self._status

    @property
    def current_url(self) -> str:
        return self._current_url

    @property
    def current_task(self) -> str:
        return self._current_task

    @property
    def current_step(self) -> int:
        return self._current_step

    @property
    def events(self) -> List[Dict[str, Any]]:
        return list(self._events)

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.add(websocket)

        # Send immediate snapshot so newly opened tabs sync seamlessly
        snapshot = {
            "type": "snapshot",
            "status": self._status,
            "current_url": self._current_url,
            "current_task": self._current_task,
            "current_step": self._current_step,
            "events": list(self._events),
            "frame": self._last_frame,
        }
        try:
            await websocket.send_json(snapshot)
        except Exception:
            await self.disconnect(websocket)

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.discard(websocket)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        async with self._lock:
            clients = list(self._connections)
        if not clients:
            return

        dead: List[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                for ws in dead:
                    self._connections.discard(ws)

    async def set_status(
        self,
        status: AgentStatus,
        *,
        task: Optional[str] = None,
        url: Optional[str] = None,
        step: Optional[int] = None,
    ) -> None:
        self._status = status
        if task is not None:
            self._current_task = task
        if url is not None:
            self._current_url = url
        if step is not None:
            self._current_step = step

        await self.broadcast(
            {
                "type": "status",
                "status": self._status,
                "current_url": self._current_url,
                "current_task": self._current_task,
                "current_step": self._current_step,
            }
        )

    async def emit_event(self, event: AgentEvent) -> None:
        if event.url:
            self._current_url = event.url
        if event.step is not None:
            self._current_step = event.step

        payload = {"type": "event", "event": event.model_dump()}
        self._events.append(event.model_dump())
        await self.broadcast(payload)

    async def emit_frame(self, frame: BrowserFrame) -> None:
        if frame.url:
            self._current_url = frame.url
        if frame.step is not None:
            self._current_step = frame.step

        data = frame.model_dump()
        self._last_frame = data
        await self.broadcast({"type": "frame", "frame": data})

    async def clear_session(self) -> None:
        self._events.clear()
        self._last_frame = None
        self._current_url = ""
        self._current_task = ""
        self._current_step = 0
        if self._status in ("completed", "error"):
            self._status = "idle"
        await self.broadcast(
            {
                "type": "cleared",
                "status": self._status,
            }
        )

    async def close_all(self) -> None:
        async with self._lock:
            clients = list(self._connections)
            self._connections.clear()
        for ws in clients:
            try:
                await ws.close()
            except Exception:
                pass
