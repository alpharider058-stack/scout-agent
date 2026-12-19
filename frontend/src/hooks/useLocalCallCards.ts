import { useCallback, useEffect, useState } from 'react';
import type { AgentEvent } from '../types';

const STORAGE_KEY = 'scout-local-call-cards-v1';
const MAX_CARDS = 60;

function loadCards(): AgentEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_CARDS) : [];
  } catch {
    return [];
  }
}

/**
 * Stores call summaries and voice-triggered web search tables exclusively
 * on the user's device/mobile browser (zero server/PC storage).
 */
export function useLocalCallCards() {
  const [cards, setCards] = useState<AgentEvent[]>(loadCards);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
    } catch {
      // ignore quota errors
    }
  }, [cards]);

  const appendCard = useCallback((kind: 'user' | 'final', title: string, detail: string) => {
    const evt: AgentEvent = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      kind,
      title,
      detail,
    };
    setCards((prev) => [...prev.slice(-(MAX_CARDS - 1)), evt]);
  }, []);

  const clearCards = useCallback(() => {
    setCards([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { cards, appendCard, clearCards };
}
