export type AgentStatus = 'idle' | 'running' | 'stopping' | 'completed' | 'error';

export type EventKind =
  | 'system'
  | 'thought'
  | 'browser'
  | 'obsidian'
  | 'mcp'
  | 'skill'
  | 'final'
  | 'error'
  | 'user';

export type AttachmentKind = 'image' | 'video' | 'audio' | 'file';

export interface ChatAttachment {
  id: string;
  name: string;
  mime_type: string;
  data_url: string;
  size: number;
  kind: AttachmentKind;
  preview?: string;
}

export interface AgentEvent {
  id: string;
  timestamp: string;
  kind: EventKind;
  title: string;
  detail: string;
  step?: number | null;
  url?: string | null;
  payload?: Record<string, unknown> | null;
}

export interface BrowserFrame {
  timestamp: string;
  image: string; // base64 JPEG
  url: string;
  title?: string;
  step?: number | null;
  width: number;
  height: number;
}

export interface SkillInfo {
  slug: string;
  name: string;
  description: string;
  triggers: string[];
  tags: string[];
  source: 'local' | 'obsidian';
  path: string;
  preview: string;
}

export interface NoteSummary {
  name: string;
  relative_path: string;
  title: string;
  tags: string[];
  excerpt: string;
  modified_at: string;
}

export interface MCPToolInfo {
  server_name: string;
  tool_name: string;
  registered_name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface MCPServerStatus {
  name: string;
  transport: 'stdio' | 'sse';
  target: string;
  status: 'connected' | 'disconnected' | 'error' | 'disabled';
  error?: string | null;
  tools_count: number;
  tools: MCPToolInfo[];
  last_checked?: string | null;
}

export interface SystemStatus {
  agent_status: AgentStatus;
  current_url: string;
  current_task: string;
  current_step: number;
  nvidia: {
    configured: boolean;
    masked_key: string;
    base_url: string;
    model: string;
    use_vision: boolean;
  };
  obsidian: {
    connected: boolean;
    path: string;
    note_count: number;
  };
  skills: {
    dir: string;
    obsidian_subfolder: string;
    count: number;
    items: SkillInfo[];
  };
  mcp: {
    config_path: string;
    config_exists: boolean;
    config_error?: string | null;
    server_count: number;
    connected_count: number;
    total_tools: number;
    servers: MCPServerStatus[];
  };
  browser: {
    headless: boolean;
    viewport_width: number;
    viewport_height: number;
  };
}
