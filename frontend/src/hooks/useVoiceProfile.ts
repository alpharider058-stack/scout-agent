import { useCallback, useEffect, useState } from 'react';
import type { VoiceProfile } from '../utils/voiceprint';

/**
 * Stores the user's compact numeric voiceprint strictly in device-local storage
 * scoped by user ID (zero audio files, zero server/Render persistence).
 * Versioned as `v1` so every user (new or existing) enrolls on their next call.
 */
function storageKey(userId: string): string {
  return `scout_voice_profile_v1_${userId}`;
}

function loadProfile(userId: string): VoiceProfile | null {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VoiceProfile;
    if (!parsed?.name || !Array.isArray(parsed.bands) || parsed.bands.length < 8) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function useVoiceProfile(userId: string) {
  const [profile, setProfile] = useState<VoiceProfile | null>(() => loadProfile(userId));

  useEffect(() => {
    setProfile(loadProfile(userId));
  }, [userId]);

  const saveProfile = useCallback(
    (next: VoiceProfile) => {
      setProfile(next);
      try {
        window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    },
    [userId]
  );

  const clearProfile = useCallback(() => {
    setProfile(null);
    try {
      window.localStorage.removeItem(storageKey(userId));
    } catch {
      // ignore
    }
  }, [userId]);

  return {
    voiceProfile: profile,
    saveVoiceProfile: saveProfile,
    clearVoiceProfile: clearProfile,
  };
}
