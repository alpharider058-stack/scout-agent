import type { ChatAttachment, NoteSummary, SkillInfo, SystemStatus } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let message = `Error ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getStatus: () => request<SystemStatus>('/api/status'),

  runTask: (payload: {
    task: string;
    active_skills: string[];
    referenced_notes: string[];
    memory_context?: string[];
    recent_history?: { role: 'user' | 'assistant'; content: string }[];
    last_image_prompt?: string;
    attachments?: Omit<ChatAttachment, 'preview'>[];
    google_access_token?: string;
    max_steps?: number;
  }) =>
    request<{ status: string; task: string; max_steps: number }>('/api/agent/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  summarizeCall: (payload: {
    transcript: { role: 'user' | 'model'; text: string }[];
    assistant_name: string;
  }) =>
    request<{ summary: string }>('/api/live/summarize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  extractMemory: (payload: { user_message: string; existing_memories: string[] }) =>
    request<{ facts: string[] }>('/api/memory/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stopTask: () =>
    request<{ status: string; stopped: boolean }>('/api/agent/stop', {
      method: 'POST',
    }),

  clearSession: () =>
    request<{ status: string; cleared: boolean }>('/api/agent/clear', {
      method: 'POST',
    }),

  listSkills: () => request<{ skills: SkillInfo[] }>('/api/skills'),

  reloadSkills: () =>
    request<{ skills: SkillInfo[] }>('/api/skills/reload', {
      method: 'POST',
    }),

  listNotes: (limit = 120) =>
    request<{ status: { connected: boolean; path: string; note_count: number }; notes: NoteSummary[] }>(
      `/api/obsidian/notes?limit=${limit}`
    ),

  searchNotes: (q: string, limit = 15) =>
    request<{ notes: NoteSummary[] }>(
      `/api/obsidian/search?q=${encodeURIComponent(q)}&limit=${limit}`
    ),

  reloadMcp: () =>
    request<SystemStatus['mcp']>('/api/mcp/reload', {
      method: 'POST',
    }),

  getGoogleOAuthStatus: () => request<{ configured: boolean }>('/api/oauth/google/status'),

  getGoogleOAuthUrl: (payload: {
    redirect_uri: string;
    state: string;
    code_challenge: string;
  }) =>
    request<{ url: string; redirect_uri: string }>('/api/oauth/google/url', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exchangeGoogleOAuthCode: (payload: {
    code: string;
    redirect_uri: string;
    code_verifier: string;
  }) =>
    request<{
      access_token: string;
      refresh_token: string;
      expires_in: number;
      email: string;
      name: string;
      picture: string;
    }>('/api/oauth/google/exchange', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  refreshGoogleOAuthToken: (refresh_token: string) =>
    request<{ access_token: string; expires_in: number }>('/api/oauth/google/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token }),
    }),
};

export function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
