import { AnimatePresence, motion } from 'framer-motion';
import { Check, Mic, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type CharacterConfig, FINISH_PALETTES } from '../hooks/useCharacterConfig';
import {
  type VoiceProfile,
  buildVoiceProfile,
  estimatePitchHz,
  extractSpectralBands,
} from '../utils/voiceprint';
import { AgentAvatar } from './AgentAvatar';
import { JellyButton } from './JellyButton';

interface VoiceEnrollmentOverlayProps {
  open: boolean;
  character: CharacterConfig;
  initialName?: string;
  onComplete: (profile: VoiceProfile) => void;
  onClose: () => void;
}

const RECORD_DURATION_MS = 4200;

export function VoiceEnrollmentOverlay({
  open,
  character,
  initialName = '',
  onComplete,
  onClose,
}: VoiceEnrollmentOverlayProps) {
  const palette = FINISH_PALETTES[character.finish];
  const displayName = character.name.trim() || 'Scout';

  const [step, setStep] = useState<'name' | 'record' | 'done'>('name');
  const [userName, setUserName] = useState(initialName);
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stopAudio = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setRecording(false);
    setLevel(0);
  }, []);

  useEffect(() => {
    if (open) {
      setStep('name');
      setUserName(initialName);
      setProgress(0);
      setError(null);
      setRecording(false);
      window.setTimeout(() => inputRef.current?.focus(), 220);
    } else {
      stopAudio();
    }
  }, [open, initialName, stopAudio]);

  useEffect(() => stopAudio, [stopAudio]);

  const cleanName = userName.trim();
  const phrase = cleanName
    ? `Hola ${displayName}, soy ${cleanName}. Recuerda siempre mi voz.`
    : `Hola ${displayName}, recuerda siempre mi voz.`;

  const handleStartRecord = useCallback(async () => {
    if (recording) return;
    setError(null);
    setProgress(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const timeData = new Float32Array(analyser.fftSize);
      const bandFrames: number[][] = [];
      const pitchSamples: number[] = [];
      let lastSampleAt = 0;

      const startedAt = performance.now();
      setRecording(true);

      const tick = (now: number) => {
        const elapsed = now - startedAt;
        const pct = Math.min(1, elapsed / RECORD_DURATION_MS);
        setProgress(pct);

        analyser.getFloatTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i];
        const rms = Math.sqrt(sum / timeData.length);
        setLevel(Math.min(1, rms * 5.2));

        // Capture voiced frames every ~65ms (skip silent background frames)
        if (rms > 0.022 && now - lastSampleAt >= 65) {
          lastSampleAt = now;
          analyser.getByteFrequencyData(freqData);
          bandFrames.push(extractSpectralBands(freqData, ctx.sampleRate, analyser.fftSize));
          const pitch = estimatePitchHz(timeData, ctx.sampleRate);
          if (pitch !== null) pitchSamples.push(pitch);
        }

        if (pct < 1) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        stopAudio();

        if (bandFrames.length < 5) {
          setProgress(0);
          setError('No se detectó suficiente voz. Acércate al micrófono y lee la frase.');
          return;
        }

        const profile = buildVoiceProfile(cleanName, phrase, bandFrames, pitchSamples);
        setStep('done');
        window.setTimeout(() => {
          onComplete(profile);
        }, 950);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopAudio();
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Activa el permiso de micrófono para continuar.'
          : 'No se pudo acceder al micrófono.';
      setError(msg);
    }
  }, [recording, cleanName, phrase, stopAudio, onComplete]);

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Reconocimiento de voz"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 22px)',
            paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 32px)',
          }}
          className="fixed inset-0 z-[90] bg-black flex flex-col items-center justify-between px-6 select-none"
        >
          {/* Close button top-right */}
          <div className="w-full flex justify-end shrink-0">
            <JellyButton
              onClick={() => {
                stopAudio();
                onClose();
              }}
              ariaLabel="Cerrar"
              intensity="subtle"
              className="w-10 h-10 rounded-full bg-white/[0.08] border border-white/10 text-white/80 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </JellyButton>
          </div>

          {/* Center companion + step content */}
          <div className="w-full max-w-[400px] flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center mb-8">
              <motion.div
                aria-hidden="true"
                animate={{
                  scale: recording ? 1.15 + level * 0.65 : step === 'done' ? 1.32 : 1.05,
                  opacity: recording ? 0.22 + level * 0.42 : step === 'done' ? 0.38 : 0.14,
                }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="pointer-events-none absolute w-48 h-48 rounded-full blur-3xl"
                style={{ backgroundColor: palette.color }}
              />
              <AgentAvatar
                config={character}
                size="hero"
                mood={recording ? 'searching' : 'idle'}
                emotionOverride={
                  step === 'done' ? { eyes: 'happy', mouth: 'smile', blush: true } : null
                }
              />
            </div>

            <AnimatePresence mode="wait">
              {step === 'name' && (
                <motion.div
                  key="enroll-name"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="w-full space-y-5"
                >
                  <div className="space-y-1.5">
                    <h2 className="text-[24px] font-semibold tracking-[-0.025em] text-white">
                      Reconocimiento de voz
                    </h2>
                    <p className="text-[14px] text-white/60 leading-relaxed">
                      Dime cómo te llamas para que {displayName} te reconozca al hablar.
                    </p>
                  </div>

                  <input
                    ref={inputRef}
                    type="text"
                    maxLength={28}
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && cleanName) setStep('record');
                    }}
                    placeholder="Tu nombre"
                    className="w-full h-13 px-5 rounded-[20px] bg-[#1C1C1E] border border-white/10 text-[16px] text-white text-center placeholder:text-white/35 focus:outline-none focus:border-white/30"
                  />

                  <JellyButton
                    onClick={() => setStep('record')}
                    disabled={!cleanName}
                    intensity="bouncy"
                    className="w-full h-12 rounded-full bg-white text-black text-[15px] font-semibold disabled:opacity-35 transition-opacity"
                  >
                    Continuar
                  </JellyButton>
                </motion.div>
              )}

              {step === 'record' && (
                <motion.div
                  key="enroll-record"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="w-full space-y-6"
                >
                  <div className="space-y-2">
                    <p className="text-[13px] font-medium text-white/50">
                      {recording ? 'Escuchando tu voz…' : 'Lee esta frase en voz alta'}
                    </p>
                    <p className="text-[20px] font-medium leading-[1.4] tracking-[-0.02em] text-white px-2">
                      «{phrase}»
                    </p>
                  </div>

                  {error && (
                    <p className="text-[13px] text-[#FF453A] px-3">{error}</p>
                  )}

                  <div className="flex flex-col items-center gap-3 pt-1">
                    <div className="relative w-[88px] h-[88px] flex items-center justify-center">
                      <svg
                        className="absolute inset-0 -rotate-90 pointer-events-none"
                        width="88"
                        height="88"
                        viewBox="0 0 88 88"
                      >
                        <circle
                          cx="44"
                          cy="44"
                          r={radius}
                          fill="none"
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth="3.5"
                        />
                        <circle
                          cx="44"
                          cy="44"
                          r={radius}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                        />
                      </svg>
                      <JellyButton
                        onClick={handleStartRecord}
                        disabled={recording}
                        ariaLabel="Grabar frase"
                        intensity="bouncy"
                        className="w-[70px] h-[70px] rounded-full bg-[#1C1C1E] border border-white/15 text-white flex items-center justify-center disabled:opacity-90"
                      >
                        <Mic className={`w-6 h-6 ${recording ? 'text-[#FF453A]' : 'text-white'}`} />
                      </JellyButton>
                    </div>
                    <p className="text-[12.5px] text-white/45">
                      {recording ? 'Sigue hablando…' : 'Pulsa el micrófono para empezar'}
                    </p>
                  </div>
                </motion.div>
              )}

              {step === 'done' && (
                <motion.div
                  key="enroll-done"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                  className="space-y-3"
                >
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#30D158]/20 text-[#30D158] flex items-center justify-center">
                    <Check className="w-6 h-6 stroke-[2.5]" />
                  </div>
                  <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-white">
                    Voz guardada, {cleanName}
                  </h2>
                  <p className="text-[14px] text-white/55">
                    Iniciando llamada con {displayName}…
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Privacy note footer */}
          <p className="text-[12px] text-white/35 text-center max-w-[300px] leading-relaxed">
            Tu perfil de voz se guarda solo en este dispositivo.
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
