"""Pydantic schemas for REST API and WebSocket events."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from uuid import uuid4

from pydantic import BaseModel, Field

AgentStatus = Literal["idle", "running", "stopping", "completed", "error"]

EventKind = Literal[
    "system",
    "thought",
    "browser",
    "obsidian",
    "mcp",
    "skill",
    "final",
    "error",
    "user",
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class AgentEvent(BaseModel):
    """Structured timeline event streamed over WebSocket."""

    id: str = Field(default_factory=lambda: uuid4().hex[:12])
    timestamp: str = Field(default_factory=utc_now_iso)
    kind: EventKind
    title: str
    detail: str = ""
    step: Optional[int] = None
    url: Optional[str] = None
    payload: Optional[Dict[str, Any]] = None


class BrowserFrame(BaseModel):
    """Live browser frame sent over WebSocket."""

    timestamp: str = Field(default_factory=utc_now_iso)
    image: str  # base64-encoded JPEG (without data URI prefix)
    url: str = ""
    title: str = ""
    step: Optional[int] = None
    width: int = 1280
    height: int = 800


class TaskAttachment(BaseModel):
    """Inline attachment sent from the PWA (zero server-side disk storage)."""

    id: str = Field(default_factory=lambda: uuid4().hex[:8])
    name: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(..., min_length=1, max_length=120)
    data_url: str = Field(..., min_length=1)
    size: int = Field(default=0, ge=0)
    kind: Literal["image", "video", "audio", "file"] = "file"


class GoogleOAuthUrlRequest(BaseModel):
    redirect_uri: str = Field(..., min_length=1)
    state: str = Field(..., min_length=1, max_length=256)
    code_challenge: str = Field(..., min_length=1, max_length=256)


class GoogleOAuthExchangeRequest(BaseModel):
    code: str = Field(..., min_length=1)
    redirect_uri: str = Field(..., min_length=1)
    code_verifier: str = Field(..., min_length=1, max_length=256)


class GoogleOAuthRefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=1)


class RunTaskRequest(BaseModel):
    """Request payload to start an autonomous agent task."""

    task: str = Field(default="", max_length=10000)
    active_skills: List[str] = Field(default_factory=list)
    referenced_notes: List[str] = Field(default_factory=list)
    memory_context: List[str] = Field(default_factory=list)
    recent_history: List[Dict[str, str]] = Field(default_factory=list)
    last_image_prompt: str = Field(default="")
    attachments: List[TaskAttachment] = Field(default_factory=list)
    google_access_token: str = Field(default="")
    max_steps: Optional[int] = Field(default=None, ge=1, le=100)


class CallSummaryRequest(BaseModel):
    """Stateless request to summarize a completed Gemini Live voice call."""

    transcript: List[Dict[str, str]] = Field(default_factory=list)
    assistant_name: str = Field(default="Scout")


class MemoryExtractRequest(BaseModel):
    """Stateless request to extract durable user facts to store ONLY on the client device."""

    user_message: str = Field(..., min_length=1, max_length=6000)
    existing_memories: List[str] = Field(default_factory=list)


class SkillInfo(BaseModel):
    """Metadata for a loaded skill markdown file."""

    slug: str
    name: str
    description: str = ""
    triggers: List[str] = Field(default_factory=list)
    tags: List[str] = Field(default_factory=list)
    source: Literal["local", "obsidian"] = "local"
    path: str
    preview: str = ""


class NoteSummary(BaseModel):
    """Lightweight summary of an Obsidian note for autocomplete and search."""

    name: str  # filename without .md
    relative_path: str
    title: str
    tags: List[str] = Field(default_factory=list)
    excerpt: str = ""
    modified_at: str = ""


class NoteDetail(NoteSummary):
    """Full Obsidian note content including parsed frontmatter and wikilinks."""

    frontmatter: Dict[str, Any] = Field(default_factory=dict)
    wikilinks: List[str] = Field(default_factory=list)
    content: str = ""


class MCPToolInfo(BaseModel):
    """Discovered MCP tool metadata."""

    server_name: str
    tool_name: str
    registered_name: str
    description: str = ""
    input_schema: Dict[str, Any] = Field(default_factory=dict)


class MCPServerStatus(BaseModel):
    """Connection status for a configured MCP server."""

    name: str
    transport: Literal["stdio", "sse"]
    target: str
    status: Literal["connected", "disconnected", "error", "disabled"]
    error: Optional[str] = None
    tools_count: int = 0
    tools: List[MCPToolInfo] = Field(default_factory=list)
    last_checked: Optional[str] = None


class SystemStatusResponse(BaseModel):
    """Aggregated health and integration status shown in Settings modal."""

    agent_status: AgentStatus
    current_url: str = ""
    current_task: str = ""
    current_step: int = 0
    nvidia: Dict[str, Any]
    obsidian: Dict[str, Any]
    skills: Dict[str, Any]
    mcp: Dict[str, Any]
    browser: Dict[str, Any]
