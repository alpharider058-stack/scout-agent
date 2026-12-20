import { useCallback, useEffect, useState } from 'react';

const MAX_MEMORIES = 40;

function loadMemories(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((m) => String(m).trim()).filter(Boolean).slice(0, MAX_MEMORIES);
  } catch {
    return [];
  }
}

/**
 * 100% client-side persistent memory isolated per user account on this device.
 * Nothing is ever persisted to the backend server or PC filesystem.
 */
export function useLocalMemory(userId: string) {
  const storageKey = `scout-u-${userId}-memory`;
  const [memories, setMemories] = useState<string[]>(() => loadMemories(storageKey));

  useEffect(() => {
    setMemories(loadMemories(storageKey));
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(memories));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, memories]);

  const addMemories = useCallback((items: string[]) => {
    const clean = items.map((s) => s.trim().slice(0, 200)).filter(Boolean);
    if (clean.length === 0) return;
    setMemories((prev) => {
      const seen = new Set(prev.map((p) => p.toLowerCase()));
      const merged = [...prev];
      for (const item of clean) {
        const key = item.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged.slice(-MAX_MEMORIES);
    });
  }, []);

  const clearMemories = useCallback(() => {
    setMemories([]);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, [storageKey]);

  return { memories, addMemories, clearMemories };
}
