"""Application configuration loaded from environment variables (.env)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Project root is two levels up from backend/app/config.py
PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Centralized configuration for Scout Autonomous Agent."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # NVIDIA NIM (OpenAI-compatible endpoint)
    nvidia_api_key: str = Field(default="", alias="NVIDIA_API_KEY")
    nvidia_base_url: str = Field(
        default="https://integrate.api.nvidia.com/v1",
        alias="NVIDIA_BASE_URL",
    )
    nvidia_model: str = Field(
        default="qwen/qwen4-35b-a3b",
        alias="NVIDIA_MODEL",
    )
    use_vision: bool = Field(default=False, alias="USE_VISION")
    llm_temperature: float = Field(default=0.2, alias="LLM_TEMPERATURE")
    llm_timeout_seconds: float = Field(default=45.0, alias="LLM_TIMEOUT_SECONDS")
    llm_max_retries: int = Field(default=2, alias="LLM_MAX_RETRIES")

    # Automatic fallback LLM (e.g. NVIDIA NIM Nemotron when primary Gemini quota runs out)
    fallback_api_key: str = Field(default="", alias="FALLBACK_API_KEY")
    fallback_base_url: str = Field(
        default="https://integrate.api.nvidia.com/v1",
        alias="FALLBACK_BASE_URL",
    )
    fallback_model: str = Field(
        default="nvidia/nemotron-3.5-super-vl-120b-a12b",
        alias="FALLBACK_MODEL",
    )
    fallback_cooldown_seconds: float = Field(default=60.0, alias="FALLBACK_COOLDOWN_SECONDS")

    # Gemini Live API (Real-time voice call)
    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY")
    gemini_live_model: str = Field(default="gemini-4-live", alias="GEMINI_LIVE_MODEL")

    # Per-user Google OAuth (Gmail / Calendar / Drive MCP — tokens stored ONLY on client device)
    google_oauth_client_id: str = Field(default="", alias="GOOGLE_OAUTH_CLIENT_ID")
    google_oauth_client_secret: str = Field(default="", alias="GOOGLE_OAUTH_CLIENT_SECRET")
    google_oauth_redirect_uri: str = Field(default="", alias="GOOGLE_OAUTH_REDIRECT_URI")

    # NVIDIA Image Generation (FLUX.3 Image Klein)
    nvidia_image_api_key: str = Field(default="", alias="NVIDIA_IMAGE_API_KEY")
    nvidia_image_model: str = Field(
        default="black-forest-labs/flux-3-image-klein",
        alias="NVIDIA_IMAGE_MODEL",
    )
    nvidia_image_url: str = Field(
        default="https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux-3-image-klein",
        alias="NVIDIA_IMAGE_URL",
    )

    # Web Push Notifications (optional; auto-generated if unset)
    vapid_public_key: str = Field(default="", alias="VAPID_PUBLIC_KEY")
    vapid_private_key: str = Field(default="", alias="VAPID_PRIVATE_KEY")
    vapid_subject: str = Field(default="mailto:scout@localhost", alias="VAPID_SUBJECT")

    # Agent execution limits
    agent_max_steps: int = Field(default=30, alias="AGENT_MAX_STEPS")
    agent_step_timeout_seconds: float = Field(default=120.0, alias="AGENT_STEP_TIMEOUT_SECONDS")
    agent_max_actions_per_step: int = Field(default=10, alias="AGENT_MAX_ACTIONS_PER_STEP")
    agent_enable_planning: bool = Field(default=False, alias="AGENT_ENABLE_PLANNING")
    agent_flash_mode: bool = Field(default=True, alias="AGENT_FLASH_MODE")

    # Browser / Playwright settings
    browser_headless: bool = Field(default=True, alias="BROWSER_HEADLESS")
    browser_viewport_width: int = Field(default=1280, alias="BROWSER_VIEWPORT_WIDTH")
    browser_viewport_height: int = Field(default=800, alias="BROWSER_VIEWPORT_HEIGHT")
    browser_min_page_load_wait: float = Field(default=0.02, alias="BROWSER_MIN_PAGE_LOAD_WAIT")
    browser_network_idle_wait: float = Field(default=0.08, alias="BROWSER_NETWORK_IDLE_WAIT")
    browser_wait_between_actions: float = Field(default=0.01, alias="BROWSER_WAIT_BETWEEN_ACTIONS")
    browser_auto_dismiss_cookies: bool = Field(default=True, alias="BROWSER_AUTO_DISMISS_COOKIES")
    browser_stream_screenshots: bool = Field(default=False, alias="BROWSER_STREAM_SCREENSHOTS")
    screenshot_quality: int = Field(default=60, alias="SCREENSHOT_QUALITY")
    screenshot_interval_seconds: float = Field(default=0.65, alias="SCREENSHOT_INTERVAL_SECONDS")

    # Obsidian Vault
    obsidian_vault_path: str = Field(
        default=str(PROJECT_ROOT / "vault_data"),
        alias="OBSIDIAN_VAULT_PATH",
    )
    obsidian_skills_subfolder: str = Field(default="", alias="OBSIDIAN_SKILLS_SUBFOLDER")

    # Skills directory
    skills_dir: str = Field(
        default=str(PROJECT_ROOT / "skills"),
        alias="SKILLS_DIR",
    )

    # MCP configuration path
    mcp_config_path: str = Field(
        default=str(PROJECT_ROOT / "mcp_config.json"),
        alias="MCP_CONFIG_PATH",
    )
    mcp_tool_timeout_seconds: float = Field(default=45.0, alias="MCP_TOOL_TIMEOUT_SECONDS")

    # Server
    host: str = Field(default="0.0.0.0", alias="HOST")
    port: int = Field(default=8000, alias="PORT")
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000",
        alias="CORS_ORIGINS",
    )
    static_dir: str = Field(
        default=str(PROJECT_ROOT / "frontend" / "dist"),
        alias="STATIC_DIR",
    )
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def resolved_vault_path(self) -> Path:
        p = Path(self.obsidian_vault_path).expanduser()
        if not p.is_absolute():
            p = (PROJECT_ROOT / p).resolve()
        return p

    @property
    def resolved_skills_dir(self) -> Path:
        p = Path(self.skills_dir).expanduser()
        if not p.is_absolute():
            p = (PROJECT_ROOT / p).resolve()
        return p

    @property
    def resolved_obsidian_skills_dir(self) -> Path | None:
        if not self.obsidian_skills_subfolder.strip():
            return None
        return (self.resolved_vault_path / self.obsidian_skills_subfolder.strip()).resolve()

    @property
    def resolved_mcp_config_path(self) -> Path:
        p = Path(self.mcp_config_path).expanduser()
        if not p.is_absolute():
            p = (PROJECT_ROOT / p).resolve()
        return p

    @property
    def nvidia_key_configured(self) -> bool:
        key = self.nvidia_api_key.strip()
        return bool(key) and not key.startswith("nvapi-your-")

    @property
    def gemini_key_configured(self) -> bool:
        key = self.gemini_api_key.strip()
        return bool(key) and not key.startswith("YOUR_")

    @property
    def fallback_configured(self) -> bool:
        key = self.fallback_api_key.strip()
        return bool(key) and not key.startswith("nvapi-your-")

    @property
    def google_oauth_configured(self) -> bool:
        return bool(self.google_oauth_client_id.strip() and self.google_oauth_client_secret.strip())

    @property
    def effective_image_api_key(self) -> str:
        return (self.nvidia_image_api_key or self.nvidia_api_key).strip()

    @property
    def masked_nvidia_key(self) -> str:
        key = self.nvidia_api_key.strip()
        if not key:
            return ""
        if len(key) <= 10:
            return "***"
        return f"{key[:8]}...{key[-4:]}"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


def reload_settings() -> Settings:
    get_settings.cache_clear()
    return get_settings()
