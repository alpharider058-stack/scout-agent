import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'scout-device-memory-v1';
const MAX_MEMORIES = 40;

function loadMemories(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((m) => String(m).trim()).filter(Boolean).slice(0, MAX_MEMORIES);
  } catch {
    return [];
  }
}

/**
 * 100% client-side persistent memory stored exclusively in this device/phone browser.
 * Nothing is ever persisted to the backend server or PC filesystem.
 */
export function useLocalMemory() {
  const [memories, setMemories] = useState<string[]>(loadMemories);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memories));
    } catch {
      // ignore storage quota errors
    }
  }, [memories]);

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
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { memories, addMemories, clearMemories };
}
