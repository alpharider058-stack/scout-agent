import { useCallback, useEffect, useState } from 'react';

export type CharacterShape =
  | 'blob'
  | 'pebble'
  | 'orb'
  | 'capsule'
  | 'bot'
  | 'cloud'
  | 'heart'
  | 'star'
  | 'cat'
  | 'ghost'
  | 'diamond';

export type CharacterFinish =
  | 'sapphire'
  | 'pearl'
  | 'emerald'
  | 'amber'
  | 'graphite'
  | 'rose'
  | 'ocean'
  | 'coral';

export type CharacterEyes = 'pills' | 'dots' | 'happy' | 'visor' | 'sparkle' | 'sleepy' | 'wink';
export type CharacterMouth = 'none' | 'smile' | 'open' | 'cat' | 'line';
export type CharacterAccessory = 'none' | 'aura' | 'halo' | 'antenna' | 'crown' | 'headphones' | 'sparkles';
export type CharacterEnergy = 'calm' | 'lively' | 'playful';
export type CharacterVoice = 'Aoede' | 'Charon' | 'Kore' | 'Puck';

export const VOICE_OPTIONS: { id: CharacterVoice; label: string; hint: string }[] = [
  { id: 'Aoede', label: 'Cercana', hint: 'Natural y cálida' },
  { id: 'Charon', label: 'Grave', hint: 'Profunda y serena' },
  { id: 'Kore', label: 'Serena', hint: 'Clara y equilibrada' },
  { id: 'Puck', label: 'Ágil', hint: 'Rápida y dinámica' },
];

export interface CharacterConfig {
  name: string;
  shape: CharacterShape;
  finish: CharacterFinish;
  eyes: CharacterEyes;
  mouth: CharacterMouth;
  blush: boolean;
  accessory: CharacterAccessory;
  energy: CharacterEnergy;
  voice: CharacterVoice;
}

export const DEFAULT_CHARACTER: CharacterConfig = {
  name: 'Scout',
  shape: 'blob',
  finish: 'sapphire',
  eyes: 'pills',
  mouth: 'none',
  blush: false,
  accessory: 'none',
  energy: 'lively',
  voice: 'Aoede',
};

const STORAGE_KEY = 'scout-character-v3';

export const FINISH_PALETTES: Record<
  CharacterFinish,
  {
    label: string;
    color: string;
    top: string;
    mid: string;
    bottom: string;
    glow: string;
    eye: string;
    blush: string;
    swatch: string;
  }
> = {
  sapphire: {
    label: 'Azul',
    color: '#0A84FF',
    top: '#0A84FF',
    mid: '#0A84FF',
    bottom: '#0A84FF',
    glow: 'rgba(10, 132, 255, 0.30)',
    eye: '#FFFFFF',
    blush: 'rgba(255, 165, 190, 0.5)',
    swatch: '#0A84FF',
  },
  pearl: {
    label: 'Blanco',
    color: '#E5E5EA',
    top: '#E5E5EA',
    mid: '#E5E5EA',
    bottom: '#E5E5EA',
    glow: 'rgba(229, 229, 234, 0.25)',
    eye: '#141416',
    blush: 'rgba(235, 128, 150, 0.4)',
    swatch: '#E5E5EA',
  },
  emerald: {
    label: 'Verde',
    color: '#30D158',
    top: '#30D158',
    mid: '#30D158',
    bottom: '#30D158',
    glow: 'rgba(48, 209, 88, 0.28)',
    eye: '#0B1F10',
    blush: 'rgba(255, 175, 190, 0.45)',
    swatch: '#30D158',
  },
  amber: {
    label: 'Ámbar',
    color: '#FF9F0A',
    top: '#FF9F0A',
    mid: '#FF9F0A',
    bottom: '#FF9F0A',
    glow: 'rgba(255, 159, 10, 0.28)',
    eye: '#1F1302',
    blush: 'rgba(230, 96, 80, 0.38)',
    swatch: '#FF9F0A',
  },
  graphite: {
    label: 'Gris',
    color: '#636366',
    top: '#636366',
    mid: '#636366',
    bottom: '#636366',
    glow: 'rgba(99, 99, 102, 0.28)',
    eye: '#FFFFFF',
    blush: 'rgba(235, 125, 145, 0.4)',
    swatch: '#636366',
  },
  rose: {
    label: 'Rosa',
    color: '#E07A96',
    top: '#E07A96',
    mid: '#E07A96',
    bottom: '#E07A96',
    glow: 'rgba(224, 122, 150, 0.28)',
    eye: '#FFFFFF',
    blush: 'rgba(255, 220, 230, 0.55)',
    swatch: '#E07A96',
  },
  ocean: {
    label: 'Cian',
    color: '#32ADE6',
    top: '#32ADE6',
    mid: '#32ADE6',
    bottom: '#32ADE6',
    glow: 'rgba(50, 173, 230, 0.28)',
    eye: '#FFFFFF',
    blush: 'rgba(255, 170, 185, 0.45)',
    swatch: '#32ADE6',
  },
  coral: {
    label: 'Coral',
    color: '#FF6B4A',
    top: '#FF6B4A',
    mid: '#FF6B4A',
    bottom: '#FF6B4A',
    glow: 'rgba(255, 107, 74, 0.28)',
    eye: '#FFFFFF',
    blush: 'rgba(255, 225, 210, 0.5)',
    swatch: '#FF6B4A',
  },
};

const VALID_SHAPES: CharacterShape[] = ['blob', 'pebble', 'orb', 'capsule', 'bot', 'cloud', 'heart', 'star', 'cat', 'ghost', 'diamond'];
const VALID_FINISHES: CharacterFinish[] = ['sapphire', 'pearl', 'emerald', 'amber', 'graphite', 'rose', 'ocean', 'coral'];
const VALID_EYES: CharacterEyes[] = ['pills', 'dots', 'happy', 'visor', 'sparkle', 'sleepy', 'wink'];
const VALID_MOUTHS: CharacterMouth[] = ['none', 'smile', 'open', 'cat', 'line'];
const VALID_ACCESSORIES: CharacterAccessory[] = ['none', 'aura', 'halo', 'antenna', 'crown', 'headphones', 'sparkles'];
const VALID_ENERGIES: CharacterEnergy[] = ['calm', 'lively', 'playful'];
const VALID_VOICES: CharacterVoice[] = ['Aoede', 'Charon', 'Kore', 'Puck'];

function loadCharacter(): CharacterConfig {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('scout-character-v2') ||
      localStorage.getItem('scout-character-v1');
    if (!raw) return DEFAULT_CHARACTER;
    const parsed = JSON.parse(raw);
    const hasNewKey = Boolean(localStorage.getItem(STORAGE_KEY));
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.slice(0, 24) : DEFAULT_CHARACTER.name,
      shape: hasNewKey && VALID_SHAPES.includes(parsed.shape) ? parsed.shape : 'blob',
      finish: VALID_FINISHES.includes(parsed.finish) ? parsed.finish : DEFAULT_CHARACTER.finish,
      eyes: VALID_EYES.includes(parsed.eyes) ? parsed.eyes : DEFAULT_CHARACTER.eyes,
      mouth: VALID_MOUTHS.includes(parsed.mouth) ? parsed.mouth : DEFAULT_CHARACTER.mouth,
      blush: typeof parsed.blush === 'boolean' ? parsed.blush : DEFAULT_CHARACTER.blush,
      accessory: hasNewKey && VALID_ACCESSORIES.includes(parsed.accessory) ? parsed.accessory : 'none',
      energy: VALID_ENERGIES.includes(parsed.energy) ? parsed.energy : DEFAULT_CHARACTER.energy,
      voice: VALID_VOICES.includes(parsed.voice) ? parsed.voice : DEFAULT_CHARACTER.voice,
    };
  } catch {
    return DEFAULT_CHARACTER;
  }
}

export function useCharacterConfig() {
  const [config, setConfig] = useState<CharacterConfig>(loadCharacter);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
  }, [config]);

  const updateConfig = useCallback((patch: Partial<CharacterConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_CHARACTER);
  }, []);

  return { config, updateConfig, resetConfig };
}
