import { motion } from 'framer-motion';
import { Phone } from 'lucide-react';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import { AgentAvatar, type EmotionOverride, type GazeTarget } from './AgentAvatar';

interface TopBarProps {
  character: CharacterConfig;
  connected: boolean;
  showCallButton?: boolean;
  gazeTarget?: GazeTarget | null;
  emotionOverride?: EmotionOverride | null;
  onOpenCustomizer: () => void;
  onStartCall: () => void;
}

export function TopBar({
  character,
  connected,
  showCallButton = false,
  gazeTarget = null,
  emotionOverride = null,
  onOpenCustomizer,
  onStartCall,
}: TopBarProps) {
  const displayName = character.name.trim() || 'Scout';

  return (
    <>
      {/* Feathered fade ending right at the mini's name */}
      <div className="header-fade-backdrop" aria-hidden="true" />

      <header
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        className="pointer-events-none absolute top-0 left-0 right-0 z-20 flex items-start justify-center"
      >
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onClick={onOpenCustomizer}
          title="Personalizar compañero"
          className="pointer-events-auto apple-focus flex flex-col items-center gap-1 rounded-[20px] px-3 py-0.5 transition-opacity"
        >
          <div className="relative">
            <AgentAvatar
              config={character}
              size="header"
              mood="idle"
              emotionOverride={emotionOverride}
              trackCursor
              gazeTarget={gazeTarget}
            />
            {!connected && (
              <span
                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#FF453A] ring-2 ring-apple-canvas"
                title="Reconectando"
              />
            )}
          </div>
          <span className="text-[12px] font-semibold tracking-[-0.015em] text-apple-label leading-none max-w-[160px] truncate">
            {displayName}
          </span>
        </motion.button>

        {/* Call button (top-right, ONLY on Chat section) */}
        {showCallButton && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            onClick={onStartCall}
            title={`Llamar a ${displayName}`}
            aria-label={`Llamar a ${displayName}`}
            style={{ top: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
            className="pointer-events-auto apple-focus absolute right-4 sm:right-6 w-10 h-10 rounded-full msg-surface flex items-center justify-center text-white hover:brightness-125 transition-all"
          >
            <Phone className="w-[17px] h-[17px] stroke-[2]" />
          </motion.button>
        )}
      </header>
    </>
  );
}
