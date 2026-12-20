import { useCallback, useEffect, useRef, useState } from 'react';

function loadSoundPref(storageKey: string): boolean {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

/**
 * Synthesizes ultra-subtle iOS-inspired harmonic micro-sounds via Web Audio API
 * (zero audio file downloads, instant offline response) paired with light haptics.
 */
export function useSoundEffects(userId: string) {
  const storageKey = `scout-u-${userId}-sounds`;
  const [enabled, setEnabled] = useState<boolean>(() => loadSoundPref(storageKey));
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    setEnabled(loadSoundPref(storageKey));
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, String(enabled));
    } catch {
      // ignore
    }
  }, [storageKey, enabled]);

  const getContext = useCallback((): AudioContext | null => {
    if (!enabled || typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctxRef.current) {
        ctxRef.current = new AudioCtx();
      }
      if (ctxRef.current.state === 'suspended') {
        ctxRef.current.resume().catch(() => {});
      }
      return ctxRef.current;
    } catch {
      return null;
    }
  }, [enabled]);

  const playTone = useCallback(
    (
      notes: { freq: number; delay: number; duration: number; gain: number; type?: OscillatorType }[],
      vibrateMs?: number | number[]
    ) => {
      if (!enabled) return;
      if (vibrateMs && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(vibrateMs);
        } catch {
          // ignore
        }
      }
      const ctx = getContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      for (const note of notes) {
        try {
          const osc = ctx.createOscillator();
          const amp = ctx.createGain();
          osc.type = note.type ?? 'sine';
          osc.frequency.setValueAtTime(note.freq, now + note.delay);

          amp.gain.setValueAtTime(0.0001, now + note.delay);
          amp.gain.exponentialRampToValueAtTime(note.gain, now + note.delay + 0.012);
          amp.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + note.duration);

          osc.connect(amp);
          amp.connect(ctx.destination);
          osc.start(now + note.delay);
          osc.stop(now + note.delay + note.duration + 0.02);
        } catch {
          // ignore individual tone failures
        }
      }
    },
    [enabled, getContext]
  );

  const playSend = useCallback(() => {
    playTone([{ freq: 520, delay: 0, duration: 0.065, gain: 0.045, type: 'sine' }], 6);
  }, [playTone]);

  const playReceive = useCallback(() => {
    playTone(
      [
        { freq: 587.33, delay: 0, duration: 0.11, gain: 0.045, type: 'sine' },
        { freq: 783.99, delay: 0.075, duration: 0.16, gain: 0.04, type: 'sine' },
      ],
      [8, 30, 8]
    );
  }, [playTone]);

  const playCallStart = useCallback(() => {
    playTone(
      [
        { freq: 440, delay: 0, duration: 0.12, gain: 0.05, type: 'sine' },
        { freq: 554.37, delay: 0.08, duration: 0.14, gain: 0.045, type: 'sine' },
        { freq: 659.25, delay: 0.16, duration: 0.22, gain: 0.042, type: 'sine' },
      ],
      10
    );
  }, [playTone]);

  const playCallEnd = useCallback(() => {
    playTone(
      [
        { freq: 523.25, delay: 0, duration: 0.11, gain: 0.045, type: 'sine' },
        { freq: 392.0, delay: 0.085, duration: 0.18, gain: 0.04, type: 'sine' },
      ],
      12
    );
  }, [playTone]);

  const toggle = useCallback(() => {
    setEnabled((v) => !v);
  }, []);

  useEffect(() => {
    return () => {
      ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
    };
  }, []);

  return {
    soundsEnabled: enabled,
    setSoundsEnabled: setEnabled,
    toggleSounds: toggle,
    playSend,
    playReceive,
    playCallStart,
    playCallEnd,
  };
}
