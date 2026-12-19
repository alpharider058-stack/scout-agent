import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { type CharacterConfig, FINISH_PALETTES } from '../hooks/useCharacterConfig';

export type AvatarMood = 'idle' | 'thinking' | 'searching' | 'completed' | 'error';

export interface GazeTarget {
  x: number;
  y: number;
  typing: boolean;
  pulse: number;
}

export interface EmotionOverride {
  eyes?: CharacterConfig['eyes'];
  mouth?: CharacterConfig['mouth'];
  blush?: boolean;
}

interface AgentAvatarProps {
  config: CharacterConfig;
  size?: 'hero' | 'header' | 'mini' | 'preview';
  mood?: AvatarMood;
  emotionOverride?: EmotionOverride | null;
  /** When true, switches to a single unified calm animation loop driven by callAudioLevel (no jarring mode switches). */
  inCall?: boolean;
  callAudioLevel?: number;
  callSpeaking?: boolean;
  interactive?: boolean;
  trackCursor?: boolean;
  gazeTarget?: GazeTarget | null;
  onClick?: () => void;
  title?: string;
}

const SIZE_MAP = {
  hero: 156,
  preview: 112,
  header: 36,
  mini: 28,
};

function renderBodyPath(shape: CharacterConfig['shape']) {
  switch (shape) {
    case 'orb':
      return <circle cx="60" cy="60" r="41" />;
    case 'capsule':
      return <rect x="26" y="18" width="68" height="84" rx="34" />;
    case 'bot':
      return (
        <>
          <rect x="12" y="52" width="10" height="18" rx="5" />
          <rect x="98" y="52" width="10" height="18" rx="5" />
          <rect x="20" y="24" width="80" height="72" rx="26" />
        </>
      );
    case 'cloud':
      return (
        <path d="M35 95 C18 95 13 81 21 69 C17 53 27 37 44 37 C50 23 72 23 78 37 C95 37 105 53 99 69 C107 81 100 95 85 95 Z" />
      );
    case 'heart':
      return (
        <path d="M60 100 C56 97 18 75 18 47 C18 30 31 20 44 20 C52 20 57 25 60 31 C63 25 68 20 76 20 C89 20 102 30 102 47 C102 75 64 97 60 100 Z" />
      );
    case 'star':
      return (
        <path d="M60 14 C66 14 70 30 76 34 C82 38 99 35 102 41 C105 47 92 58 92 65 C92 72 103 86 98 92 C93 97 78 90 71 94 C64 97 62 108 60 108 C58 108 56 97 49 94 C42 90 27 97 22 92 C17 86 28 72 28 65 C28 58 15 47 18 41 C21 35 38 38 44 34 C50 30 54 14 60 14 Z" />
      );
    case 'cat':
      return (
        <path d="M24 44 L22 19 C22 16 26 14 29 17 L44 30 C49 28 54 27 60 27 C66 27 71 28 76 30 L91 17 C94 14 98 16 98 19 L96 44 C100 50 102 56 102 64 C102 88 86 102 60 102 C34 102 18 88 18 64 C18 56 20 50 24 44 Z" />
      );
    case 'ghost':
      return (
        <path d="M22 62 C22 34 38 19 60 19 C82 19 98 34 98 62 L98 92 C98 97 92 99 88 95 C84 91 79 91 75 95 C71 99 66 99 62 95 C60 93 58 93 56 95 C52 99 47 99 43 95 C39 91 34 91 30 95 C26 99 22 97 22 92 Z" />
      );
    case 'diamond':
      return (
        <path d="M60 17 C67 17 98 46 101 59 C104 71 71 103 60 103 C49 103 16 71 19 59 C22 46 53 17 60 17 Z" />
      );
    case 'pebble':
      return (
        <path d="M60 20 C88 20 102 36 102 62 C102 88 86 102 60 102 C34 102 18 88 18 62 C18 36 32 20 60 20 Z" />
      );
    case 'blob':
    default:
      // Soft organic frameless color blot
      return (
        <path d="M63 18 C82 17 96 28 102 45 C108 62 103 83 89 94 C75 104 54 106 37 98 C21 90 12 72 15 54 C18 37 31 24 47 20 C52 19 58 18 63 18 Z" />
      );
  }
}

function renderEyes(eyes: CharacterConfig['eyes'], color: string, blinking: boolean) {
  if (blinking && eyes !== 'visor' && eyes !== 'sleepy') {
    return (
      <g stroke={color} strokeWidth="3.8" strokeLinecap="round" fill="none">
        <line x1="40" y1="60" x2="50" y2="60" />
        <line x1="70" y1="60" x2="80" y2="60" />
      </g>
    );
  }

  switch (eyes) {
    case 'dots':
      return (
        <g fill={color}>
          <circle cx="46" cy="59" r="5.5" />
          <circle cx="74" cy="59" r="5.5" />
        </g>
      );
    case 'happy':
      return (
        <g stroke={color} strokeWidth="4.2" strokeLinecap="round" fill="none">
          <path d="M40 62 Q46 53 52 62" />
          <path d="M68 62 Q74 53 80 62" />
        </g>
      );
    case 'sleepy':
      return (
        <g stroke={color} strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M40 58 Q46 64 52 58" />
          <path d="M68 58 Q74 64 80 58" />
        </g>
      );
    case 'wink':
      return (
        <g>
          <rect x="42" y="51" width="8.5" height="15" rx="4.25" fill={color} />
          <path d="M68 60 Q74 53 80 60" stroke={color} strokeWidth="4" strokeLinecap="round" fill="none" />
        </g>
      );
    case 'sparkle':
      return (
        <g fill={color}>
          <path d="M46 50 L48.3 56.7 L55 59 L48.3 61.3 L46 68 L43.7 61.3 L37 59 L43.7 56.7 Z" />
          <path d="M74 50 L76.3 56.7 L83 59 L76.3 61.3 L74 68 L71.7 61.3 L65 59 L71.7 56.7 Z" />
        </g>
      );
    case 'visor':
      return (
        <g>
          <rect
            x="35"
            y="52"
            width="50"
            height="14.5"
            rx="7.25"
            fill={color === '#FFFFFF' ? 'rgba(0,0,0,0.32)' : 'rgba(255,255,255,0.45)'}
          />
          <rect x="43" y="57.2" width="12.5" height="4.2" rx="2.1" fill={color} />
          <rect x="64.5" y="57.2" width="12.5" height="4.2" rx="2.1" fill={color} />
        </g>
      );
    case 'pills':
    default:
      return (
        <g fill={color}>
          <rect x="42" y="51" width="8.5" height="15.5" rx="4.25" />
          <rect x="69.5" y="51" width="8.5" height="15.5" rx="4.25" />
        </g>
      );
  }
}

function renderMouth(mouth: CharacterConfig['mouth'], color: string) {
  switch (mouth) {
    case 'smile':
      return (
        <path
          d="M52 74 Q60 80.5 68 74"
          stroke={color}
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
        />
      );
    case 'open':
      return <ellipse cx="60" cy="76" rx="5.2" ry="4" fill={color} />;
    case 'cat':
      return (
        <path
          d="M50 74 Q55 79 60 74 Q65 79 70 74"
          stroke={color}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      );
    case 'line':
      return (
        <line
          x1="54"
          y1="75"
          x2="66"
          y2="75"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
        />
      );
    case 'none':
    default:
      return null;
  }
}

export function AgentAvatar({
  config,
  size = 'hero',
  mood = 'idle',
  emotionOverride = null,
  inCall = false,
  callAudioLevel = 0,
  callSpeaking = false,
  interactive = false,
  trackCursor = false,
  gazeTarget = null,
  onClick,
  title,
}: AgentAvatarProps) {
  const palette = FINISH_PALETTES[config.finish];
  const px = SIZE_MAP[size];
  const ref = useRef<HTMLDivElement>(null);

  const [cursorGaze, setCursorGaze] = useState({ x: 0, y: 0 });
  const [typingGaze, setTypingGaze] = useState<{ x: number; y: number } | null>(null);
  const [blinking, setBlinking] = useState(false);
  const [hop, setHop] = useState(0);

  const speedMul = config.energy === 'calm' ? 1.35 : config.energy === 'playful' ? 0.78 : 1.0;
  const floatAmp = config.energy === 'calm' ? 3 : config.energy === 'playful' ? 9 : 6;

  // Natural blink
  useEffect(() => {
    if (size === 'mini') return;
    let timeout: number;
    const scheduleBlink = () => {
      timeout = window.setTimeout(() => {
        setBlinking(true);
        window.setTimeout(() => setBlinking(false), 135);
        scheduleBlink();
      }, 2800 + Math.random() * 3400);
    };
    scheduleBlink();
    return () => window.clearTimeout(timeout);
  }, [size]);

  // Cursor gaze tracking
  useEffect(() => {
    if (!trackCursor) return;
    const handleMove = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxX = size === 'hero' || size === 'preview' ? 7 : 5.5;
      const maxY = size === 'hero' || size === 'preview' ? 5.5 : 4.5;
      const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / 260));
      const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / 240));
      setCursorGaze({ x: dx * maxX, y: dy * maxY });
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [trackCursor, size]);

  // Live typing caret gaze tracking
  useEffect(() => {
    if (!gazeTarget || !gazeTarget.typing) {
      setTypingGaze(null);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = Math.max(-1, Math.min(1, (gazeTarget.x - cx) / 220));
    const dy = Math.max(-1, Math.min(1, (gazeTarget.y - cy) / 280));
    setTypingGaze({ x: dx * 8.2, y: Math.max(-4, Math.min(7.2, dy * 7.8)) });
  }, [gazeTarget]);

  const activeGaze = typingGaze ?? cursorGaze;
  const isTyping = Boolean(gazeTarget?.typing && typingGaze);
  const headTilt = isTyping ? activeGaze.x * 0.9 : activeGaze.x * 0.4;

  // Soft organic blot breathing/morph motion (single unified loop when inCall!)
  const isBlob = config.shape === 'blob';
  const bodyAnim = inCall
    ? {
        scaleX: 1 + callAudioLevel * 0.14,
        scaleY: 1 + callAudioLevel * 0.11,
        rotate: callSpeaking ? Math.sin(callAudioLevel * Math.PI) * 1.6 : 0,
        y: -callAudioLevel * 5,
      }
    : mood === 'thinking'
      ? { scale: [1, 1.07, 0.96, 1], rotate: [-5, 5, -5] }
      : mood === 'searching'
        ? { rotate: [-6, 6, -6], scaleX: [1, 1.06, 0.95, 1] }
        : isTyping
          ? { scale: [1, 1.04, 1], rotate: headTilt }
          : isBlob
            ? {
                scaleX: [1, 1.045, 0.965, 1],
                scaleY: [1, 0.96, 1.04, 1],
                rotate: [headTilt - 3, headTilt + 3, headTilt - 3],
                y: size === 'hero' ? [0, -floatAmp, 0] : 0,
              }
            : size === 'hero'
              ? { y: [0, -floatAmp, 0], rotate: [headTilt - 1.5, headTilt + 1.5, headTilt - 1.5] }
              : { rotate: headTilt };

  const bodyTransition = inCall
    ? { type: 'spring' as const, stiffness: 180, damping: 20, mass: 0.7 }
    : mood === 'thinking'
      ? { duration: 1.8 * speedMul, repeat: Infinity, ease: 'easeInOut' as const }
      : mood === 'searching'
        ? { duration: 1.2 * speedMul, repeat: Infinity, ease: 'easeInOut' as const }
        : isTyping
          ? { type: 'spring' as const, stiffness: 320, damping: 18 }
          : { duration: 5.2 * speedMul, repeat: Infinity, ease: 'easeInOut' as const };

  const eyeAnim = inCall
    ? {
        x: 0,
        y: callSpeaking ? -callAudioLevel * 2.5 : 0,
        scaleY: callSpeaking ? 1 + callAudioLevel * 0.08 : 1,
      }
    : mood === 'searching'
      ? { x: [-5, 5, -5], y: 0 }
      : mood === 'thinking'
        ? { x: [-3, 3, -3], y: -2.5 }
        : { x: activeGaze.x, y: activeGaze.y };

  const eyeTransition = inCall
    ? { type: 'spring' as const, stiffness: 200, damping: 24 }
    : mood === 'searching'
      ? { duration: 1.25 * speedMul, repeat: Infinity, ease: 'easeInOut' as const }
      : mood === 'thinking'
        ? { duration: 2.0 * speedMul, repeat: Infinity, ease: 'easeInOut' as const }
        : isTyping
          ? { type: 'spring' as const, stiffness: 420, damping: 26 }
          : { type: 'spring' as const, stiffness: 240, damping: 22 };

  const keyPulse = isTyping ? gazeTarget?.pulse ?? 0 : 0;

  const content = (
    <motion.div
      ref={ref}
      style={{ width: px, height: px }}
      animate={
        hop > 0
          ? { scale: [1, 1.14, 0.94, 1.03, 1], y: [0, -7, 2, 0] }
          : keyPulse > 0 && (size === 'hero' || size === 'header')
            ? { scaleY: [1, 0.96, 1.02, 1], scaleX: [1, 1.035, 0.99, 1] }
            : undefined
      }
      transition={{ duration: hop > 0 ? 0.45 : 0.16, ease: 'easeOut' }}
      className="relative flex items-center justify-center select-none"
    >
      {/* Optional soft color aura */}
      {config.accessory === 'aura' && (
        <motion.div
          animate={{ scale: [0.95, 1.14, 0.95], opacity: [0.4, 0.72, 0.4] }}
          transition={{ duration: 3.6 * speedMul, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            background: `radial-gradient(circle, ${palette.glow} 0%, transparent 72%)`,
          }}
          className={`absolute rounded-full pointer-events-none ${
            size === 'mini' || size === 'header' ? '-inset-2' : '-inset-7'
          }`}
        />
      )}

      <motion.svg
        viewBox="0 0 120 120"
        className="w-full h-full overflow-visible relative z-10"
        animate={bodyAnim}
        transition={bodyTransition}
      >
        {/* Headphones Accessory */}
        {config.accessory === 'headphones' && (
          <g fill={palette.color}>
            <path
              d="M17 58 C17 24 40 12 60 12 C80 12 103 24 103 58"
              fill="none"
              stroke={palette.color}
              strokeWidth={size === 'mini' || size === 'header' ? '8' : '6'}
              strokeLinecap="round"
            />
            <rect x="8" y="48" width="14" height="26" rx="7" />
            <rect x="98" y="48" width="14" height="26" rx="7" />
          </g>
        )}

        {/* Antenna Accessory */}
        {config.accessory === 'antenna' && (
          <motion.g
            animate={{ rotate: [-5, 5, -5] }}
            transition={{ duration: 2.8 * speedMul, repeat: Infinity, ease: 'easeInOut' }}
            style={{ originX: '60px', originY: '26px' }}
          >
            <line
              x1="60"
              y1="26"
              x2="60"
              y2="11"
              stroke={palette.color}
              strokeWidth={size === 'mini' || size === 'header' ? '5' : '3.5'}
              strokeLinecap="round"
            />
            <circle cx="60" cy="9" r={size === 'mini' || size === 'header' ? '7' : '5.5'} fill={palette.color} />
          </motion.g>
        )}

        {/* Halo Accessory */}
        {config.accessory === 'halo' && (
          <motion.ellipse
            cx="60"
            cy="12"
            rx="27"
            ry="6"
            fill="none"
            stroke={palette.color}
            strokeWidth={size === 'mini' || size === 'header' ? '4.5' : '3'}
            animate={{ y: [-1.5, 1.5, -1.5] }}
            transition={{ duration: 3.1 * speedMul, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {/* Crown Accessory */}
        {config.accessory === 'crown' && (
          <path d="M42 23 L45 10 L54 17 L60 7 L66 17 L75 10 L78 23 Z" fill={palette.color} />
        )}

        {/* Orbiting Sparkles Accessory */}
        {config.accessory === 'sparkles' && (
          <motion.g
            animate={{ rotate: 360 }}
            transition={{ duration: 16 * speedMul, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '60px', originY: '60px' }}
            fill={palette.color}
          >
            <path d="M10 38 L12 43 L17 45 L12 47 L10 52 L8 47 L3 45 L8 43 Z" />
            <path d="M108 72 L109.5 76 L113.5 77.5 L109.5 79 L108 83 L106.5 79 L102.5 77.5 L106.5 76 Z" />
            <circle cx="96" cy="20" r="3" />
          </motion.g>
        )}

        {/* Pure Single-Color Frameless Body (zero outline, zero gradient, zero shine) */}
        <g fill={palette.color}>{renderBodyPath(config.shape)}</g>

        {/* Face Group */}
        <motion.g animate={eyeAnim} transition={eyeTransition}>
          {(emotionOverride?.blush ?? config.blush) && (
            <g fill={palette.blush}>
              <ellipse cx="35" cy="70" rx="7" ry="4" />
              <ellipse cx="85" cy="70" rx="7" ry="4" />
            </g>
          )}
          {renderEyes(emotionOverride?.eyes ?? config.eyes, palette.eye, blinking)}
          {renderMouth(emotionOverride?.mouth ?? config.mouth, palette.eye)}
        </motion.g>
      </motion.svg>
    </motion.div>
  );

  if (interactive) {
    return (
      <motion.button
        type="button"
        onClick={() => {
          setHop((h) => h + 1);
          onClick?.();
        }}
        title={title}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className="apple-focus rounded-full cursor-pointer focus:outline-none"
      >
        {content}
      </motion.button>
    );
  }

  return content;
}
