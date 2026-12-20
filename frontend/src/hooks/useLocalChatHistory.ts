import { useCallback, useEffect, useState } from 'react';
import type { AgentEvent } from '../types';

const MAX_SAVED_EVENTS = 250;

function loadHistory(storageKey: string): AgentEvent[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.id === 'string' && (e.kind === 'user' || e.kind === 'final'))
      .slice(-MAX_SAVED_EVENTS);
  } catch {
    return [];
  }
}

/**
 * Automatically persists the ENTIRE chat isolated per user account strictly on
 * this device inside localStorage — zero data is stored on the server/Render.
 */
export function useLocalChatHistory(userId: string) {
  const storageKey = `scout-u-${userId}-history`;
  const [history, setHistory] = useState<AgentEvent[]>(() => loadHistory(storageKey));

  useEffect(() => {
    setHistory(loadHistory(storageKey));
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(history));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, history]);

  const mergeEvents = useCallback((incoming: AgentEvent[]) => {
    const relevant = incoming.filter((e) => e.kind === 'user' || e.kind === 'final');
    if (relevant.length === 0) return;

    setHistory((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      let changed = false;
      const next = [...prev];
      for (const evt of relevant) {
        if (!seen.has(evt.id)) {
          seen.add(evt.id);
          next.push(evt);
          changed = true;
        }
      }
      if (!changed) return prev;
      next.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      return next.slice(-MAX_SAVED_EVENTS);
    });
  }, []);

  const appendCard = useCallback((kind: 'user' | 'final', title: string, detail: string) => {
    const evt: AgentEvent = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      kind,
      title,
      detail,
    };
    setHistory((prev) => [...prev.slice(-(MAX_SAVED_EVENTS - 1)), evt]);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, [storageKey]);

  return { history, mergeEvents, appendCard, clearHistory };
}
