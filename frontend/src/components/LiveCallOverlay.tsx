import { AnimatePresence, motion } from 'framer-motion';
import {
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { type CharacterConfig, FINISH_PALETTES } from '../hooks/useCharacterConfig';
import type { CallState, VideoMode } from '../hooks/useGeminiLiveCall';
import { AgentAvatar } from './AgentAvatar';

interface LiveCallOverlayProps {
  open: boolean;
  character: CharacterConfig;
  callState: CallState;
  muted: boolean;
  speakerOn: boolean;
  videoMode: VideoMode;
  videoStream: MediaStream | null;
  searchingTask: string | null;
  error: string | null;
  caption: string;
  audioLevel: number;
  voiceSource: 'none' | 'user' | 'model';
  durationSeconds: number;
  onToggleSpeaker: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  onEndCall: () => void;
}

function formatDuration(total: number): string {
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function LiveCallOverlay({
  open,
  character,
  callState,
  muted,
  speakerOn,
  videoMode,
  videoStream,
  searchingTask,
  error,
  caption,
  audioLevel,
  voiceSource,
  durationSeconds,
  onToggleSpeaker,
  onToggleMute,
  onToggleCamera,
  onToggleScreen,
  onEndCall,
}: LiveCallOverlayProps) {
  const palette = FINISH_PALETTES[character.finish];
  const displayName = character.name.trim() || 'Scout';
  const previewVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = previewVideoRef.current;
    if (el) {
      el.srcObject = videoStream;
    }
  }, [videoStream]);

  const statusText = searchingTask
    ? 'Buscando en la web…'
    : callState === 'connecting'
      ? 'Conectando…'
      : callState === 'error'
        ? error || 'Error de conexión'
        : callState === 'speaking'
          ? 'Hablando'
          : muted
            ? 'Silenciado'
            : 'Escuchando';

  const auraScale = callState === 'connecting' ? 1.12 : 1 + audioLevel * 0.55;
  const auraOpacity =
    callState === 'connecting'
      ? 0.28
      : callState === 'error'
        ? 0.08
        : 0.14 + audioLevel * 0.36;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Llamada con ${displayName}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 28px)',
            paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 28px)',
          }}
          className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-between px-6 select-none"
        >
          {/* Optional Camera / Screen Preview Thumbnail */}
          <AnimatePresence>
            {videoStream && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                style={{ top: 'calc(env(safe-area-inset-top, 0px) + 18px)' }}
                className="absolute right-5 w-28 sm:w-36 aspect-video rounded-[14px] overflow-hidden border border-white/15 bg-[#1C1C1E] shadow-lg"
              >
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${videoMode === 'camera' ? 'scale-x-[-1]' : ''}`}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Top Call Header */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col items-center gap-1.5"
          >
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-white">
              {displayName}
            </h2>
            <div className="h-5 flex items-center justify-center">
              <AnimatePresence mode="wait">
                <motion.p
                  key={statusText}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className={`text-[14px] font-medium tabular-nums ${
                    callState === 'error' ? 'text-[#FF453A]' : 'text-[#A1A1A6]'
                  }`}
                >
                  {callState === 'connected' || callState === 'speaking'
                    ? `${statusText} · ${formatDuration(durationSeconds)}`
                    : statusText}
                </motion.p>
              </AnimatePresence>
            </div>
          </motion.div>

          {/* Center Unified Voice-Reactive Companion */}
          <div className="flex flex-col items-center justify-center gap-8">
            <motion.div
              initial={{ scale: 0.88, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              className="relative flex items-center justify-center w-56 h-56"
            >
              <motion.div
                animate={{ scale: auraScale, opacity: auraOpacity }}
                transition={{ type: 'spring', stiffness: 120, damping: 22, mass: 0.8 }}
                style={{ backgroundColor: palette.color }}
                className="absolute w-44 h-44 rounded-full blur-[54px] pointer-events-none"
              />

              <motion.div
                animate={{
                  scale: 0.94 + audioLevel * 0.42,
                  opacity: audioLevel > 0.04 ? Math.min(0.32, audioLevel * 0.45) : 0,
                }}
                transition={{ type: 'spring', stiffness: 140, damping: 24 }}
                style={{ borderColor: palette.color }}
                className="absolute w-44 h-44 rounded-full border pointer-events-none"
              />

              <motion.div
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 4.6, repeat: Infinity, ease: 'easeInOut' }}
              >
                <AgentAvatar
                  config={character}
                  size="hero"
                  inCall
                  callAudioLevel={audioLevel}
                  callSpeaking={callState === 'speaking' || voiceSource === 'model'}
                />
              </motion.div>
            </motion.div>

            {/* Subtle live caption or web search pill */}
            <div className="min-h-[48px] max-w-[480px] text-center px-4 flex flex-col items-center justify-start gap-2">
              <AnimatePresence mode="wait">
                {searchingTask ? (
                  <motion.span
                    key="searching-pill"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="px-3.5 py-1.5 rounded-full bg-[#1C1C1E] border border-white/10 text-[12.5px] text-white/85"
                  >
                    {searchingTask}
                  </motion.span>
                ) : caption ? (
                  <motion.p
                    key="caption"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.28, ease: 'easeOut' }}
                    className="text-[15px] leading-relaxed text-white/80"
                  >
                    {caption.trim()}
                  </motion.p>
                ) : null}
              </AnimatePresence>
            </div>
          </div>

          {/* Bottom Controls */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col items-center gap-5 pb-2"
          >
            {/* Optional secondary video controls: Cámara | Pantalla */}
            <div className="flex items-center gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onToggleCamera}
                className={`apple-focus h-9 px-3.5 rounded-full text-[12.5px] font-medium flex items-center gap-2 transition-colors ${
                  videoMode === 'camera'
                    ? 'bg-white text-black'
                    : 'bg-[#1C1C1E] text-white/85 border border-white/10 hover:bg-[#2C2C2E]'
                }`}
              >
                {videoMode === 'camera' ? (
                  <VideoOff className="w-3.5 h-3.5" />
                ) : (
                  <Video className="w-3.5 h-3.5" />
                )}
                <span>Cámara</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onToggleScreen}
                className={`apple-focus h-9 px-3.5 rounded-full text-[12.5px] font-medium flex items-center gap-2 transition-colors ${
                  videoMode === 'screen'
                    ? 'bg-white text-black'
                    : 'bg-[#1C1C1E] text-white/85 border border-white/10 hover:bg-[#2C2C2E]'
                }`}
              >
                {videoMode === 'screen' ? (
                  <MonitorOff className="w-3.5 h-3.5" />
                ) : (
                  <Monitor className="w-3.5 h-3.5" />
                )}
                <span>Pantalla</span>
              </motion.button>
            </div>

            {/* Primary 3 Call Controls: Altavoz | Finalizar | Silenciar */}
            <div className="flex items-center justify-center gap-7">
              <div className="flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={onToggleSpeaker}
                  aria-label={speakerOn ? 'Desactivar altavoz' : 'Activar altavoz'}
                  className={`apple-focus w-16 h-16 rounded-full flex items-center justify-center transition-colors duration-200 ${
                    speakerOn
                      ? 'bg-white text-black'
                      : 'bg-[#1C1C1E] text-white border border-white/10 hover:bg-[#2C2C2E]'
                  }`}
                >
                  {speakerOn ? (
                    <Volume2 className="w-6 h-6 stroke-[2]" />
                  ) : (
                    <VolumeX className="w-6 h-6 stroke-[2]" />
                  )}
                </motion.button>
                <span className="text-[12px] font-medium text-[#A1A1A6]">Altavoz</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={onEndCall}
                  aria-label="Finalizar llamada"
                  className="apple-focus w-16 h-16 rounded-full bg-[#FF3B30] text-white flex items-center justify-center hover:brightness-110 transition-all duration-200"
                >
                  <PhoneOff className="w-6 h-6 stroke-[2.2]" />
                </motion.button>
                <span className="text-[12px] font-medium text-[#A1A1A6]">Finalizar</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={onToggleMute}
                  aria-label={muted ? 'Activar micrófono' : 'Silenciar micrófono'}
                  className={`apple-focus w-16 h-16 rounded-full flex items-center justify-center transition-colors duration-200 ${
                    muted
                      ? 'bg-white text-black'
                      : 'bg-[#1C1C1E] text-white border border-white/10 hover:bg-[#2C2C2E]'
                  }`}
                >
                  {muted ? (
                    <MicOff className="w-6 h-6 stroke-[2]" />
                  ) : (
                    <Mic className="w-6 h-6 stroke-[2]" />
                  )}
                </motion.button>
                <span className="text-[12px] font-medium text-[#A1A1A6]">Silenciar</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
