import { motion } from 'framer-motion';
import { ArrowLeft, ChevronRight, Phone, Settings } from 'lucide-react';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import { AgentAvatar, type EmotionOverride, type GazeTarget } from './AgentAvatar';
import { JellyButton } from './JellyButton';

export type AppSection = 'chat' | 'settings';

interface TopBarProps {
  character: CharacterConfig;
  connected: boolean;
  section: AppSection;
  hasConfigWarning?: boolean;
  gazeTarget?: GazeTarget | null;
  emotionOverride?: EmotionOverride | null;
  onOpenCustomizer: () => void;
  onToggleSection: () => void;
  onStartCall: () => void;
}

export function TopBar({
  character,
  connected,
  section,
  hasConfigWarning = false,
  gazeTarget = null,
  emotionOverride = null,
  onOpenCustomizer,
  onToggleSection,
  onStartCall,
}: TopBarProps) {
  const displayName = character.name.trim() || 'Scout';
  const inSettings = section === 'settings';

  return (
    <>
      {/* Feathered fade ending cleanly below the mini's name (safe-area aware) */}
      <div className="header-fade-backdrop" aria-hidden="true" />

      <header
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        className="pointer-events-none absolute top-0 left-0 right-0 z-20 flex items-start justify-center"
      >
        {/* Top-left: Frosted liquid-glass circle (Settings in Chat / Back in Settings) */}
        <JellyButton
          onClick={onToggleSection}
          title={inSettings ? 'Volver al chat' : 'Configuración'}
          ariaLabel={inSettings ? 'Volver al chat' : 'Configuración'}
          intensity="bouncy"
          maxPull={14}
          pressScale={1.12}
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
          className="pointer-events-auto apple-focus !absolute left-4 sm:left-6 w-11 h-11 rounded-full glass-circle-btn flex items-center justify-center text-white"
        >
          {inSettings ? (
            <ArrowLeft className="w-[19px] h-[19px] stroke-[1.9]" />
          ) : (
            <Settings className="w-[18px] h-[18px] stroke-[1.8]" />
          )}
          {!inSettings && hasConfigWarning && (
            <span className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-[#FF9500]" />
          )}
        </JellyButton>

        {/* Top-center: Mini companion + frosted floating name pill with chevron */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18 }}
          onClick={onOpenCustomizer}
          title="Personalizar compañero"
          className="pointer-events-auto apple-focus flex flex-col items-center rounded-[22px] px-2 pt-0.5 transition-opacity"
        >
          <div className="relative z-10">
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
          <span className="-mt-1.5 relative z-20 inline-flex items-center gap-0.5 h-[22px] pl-2.5 pr-1.5 rounded-full name-glass-pill text-[12.5px] font-semibold tracking-[-0.01em] text-white leading-none max-w-[168px]">
            <span className="truncate">{displayName}</span>
            <ChevronRight className="w-3 h-3 text-white/60 stroke-[2.4] shrink-0" />
          </span>
        </motion.button>

        {/* Top-right: Frosted liquid-glass Call button (Chat only, symmetric) */}
        {!inSettings && (
          <JellyButton
            onClick={onStartCall}
            title={`Llamar a ${displayName}`}
            ariaLabel={`Llamar a ${displayName}`}
            intensity="bouncy"
            maxPull={14}
            pressScale={1.12}
            style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
            className="pointer-events-auto apple-focus !absolute right-4 sm:right-6 w-11 h-11 rounded-full glass-circle-btn flex items-center justify-center text-white"
          >
            <Phone className="w-[18px] h-[18px] stroke-[1.8]" />
          </JellyButton>
        )}
      </header>
    </>
  );
}
