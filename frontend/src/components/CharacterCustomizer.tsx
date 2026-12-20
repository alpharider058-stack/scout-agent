import { AnimatePresence, motion } from 'framer-motion';
import { RotateCcw, Shuffle, X } from 'lucide-react';
import { useState } from 'react';
import {
  type CharacterAccessory,
  type CharacterConfig,
  type CharacterEnergy,
  type CharacterEyes,
  type CharacterFinish,
  type CharacterMouth,
  type CharacterShape,
  FINISH_PALETTES,
  VOICE_OPTIONS,
} from '../hooks/useCharacterConfig';
import { AgentAvatar } from './AgentAvatar';
import { JellyButton } from './JellyButton';

interface CharacterCustomizerProps {
  open: boolean;
  config: CharacterConfig;
  onChange: (patch: Partial<CharacterConfig>) => void;
  onReset: () => void;
  onClose: () => void;
}

type TabId = 'body' | 'face' | 'style';

const TABS: { id: TabId; label: string }[] = [
  { id: 'body', label: 'Cuerpo' },
  { id: 'face', label: 'Expresión' },
  { id: 'style', label: 'Estilo' },
];

const SHAPES: { id: CharacterShape; label: string }[] = [
  { id: 'blob', label: 'Mancha' },
  { id: 'pebble', label: 'Gota' },
  { id: 'orb', label: 'Esfera' },
  { id: 'capsule', label: 'Cápsula' },
  { id: 'bot', label: 'Robot' },
  { id: 'cloud', label: 'Nube' },
  { id: 'cat', label: 'Gato' },
  { id: 'ghost', label: 'Fantasma' },
  { id: 'heart', label: 'Corazón' },
  { id: 'star', label: 'Estrella' },
  { id: 'diamond', label: 'Gema' },
];

const EYES: { id: CharacterEyes; label: string }[] = [
  { id: 'pills', label: 'Suaves' },
  { id: 'dots', label: 'Puntos' },
  { id: 'happy', label: 'Alegre' },
  { id: 'wink', label: 'Guiño' },
  { id: 'sparkle', label: 'Brillo' },
  { id: 'sleepy', label: 'Calma' },
  { id: 'visor', label: 'Visor' },
];

const MOUTHS: { id: CharacterMouth; label: string }[] = [
  { id: 'none', label: 'Puro' },
  { id: 'smile', label: 'Sonrisa' },
  { id: 'cat', label: 'Gatito' },
  { id: 'open', label: 'Curioso' },
  { id: 'line', label: 'Sereno' },
];

const ACCESSORIES: { id: CharacterAccessory; label: string }[] = [
  { id: 'none', label: 'Ninguno' },
  { id: 'aura', label: 'Aura' },
  { id: 'halo', label: 'Halo' },
  { id: 'antenna', label: 'Antena' },
  { id: 'crown', label: 'Corona' },
  { id: 'headphones', label: 'Cascos' },
  { id: 'sparkles', label: 'Destellos' },
];

const ENERGIES: { id: CharacterEnergy; label: string }[] = [
  { id: 'calm', label: 'Calmado' },
  { id: 'lively', label: 'Vivo' },
  { id: 'playful', label: 'Juguetón' },
];

const FINISHES: CharacterFinish[] = [
  'sapphire',
  'pearl',
  'emerald',
  'amber',
  'graphite',
  'rose',
  'ocean',
  'coral',
];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function CharacterCustomizer({
  open,
  config,
  onChange,
  onReset,
  onClose,
}: CharacterCustomizerProps) {
  const [tab, setTab] = useState<TabId>('body');
  const [popKey, setPopKey] = useState(0);

  const patchWithPop = (patch: Partial<CharacterConfig>) => {
    onChange(patch);
    setPopKey((k) => k + 1);
  };

  const handleRandomize = () => {
    patchWithPop({
      shape: pickRandom(SHAPES).id,
      finish: pickRandom(FINISHES),
      eyes: pickRandom(EYES).id,
      mouth: pickRandom(MOUTHS).id,
      accessory: pickRandom(ACCESSORIES).id,
      blush: Math.random() > 0.45,
      energy: pickRandom(ENERGIES).id,
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/30 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Personalizar compañero"
            initial={{ opacity: 0, scale: 0.93, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="relative w-full max-w-[508px] max-h-[88vh] flex flex-col rounded-[30px] liquid-glass overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 pt-5 pb-2 flex items-center justify-between shrink-0">
              <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-apple-label">
                Personalizar compañero
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleRandomize}
                  title="Sorpréndeme"
                  className="apple-focus w-8 h-8 rounded-full flex items-center justify-center text-apple-secondary hover:text-apple-label hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReset();
                    setPopKey((k) => k + 1);
                  }}
                  title="Restablecer"
                  className="apple-focus w-8 h-8 rounded-full flex items-center justify-center text-apple-secondary hover:text-apple-label hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar"
                  className="apple-focus w-8 h-8 rounded-full flex items-center justify-center text-apple-secondary hover:text-apple-label hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Live Stage + Name Input */}
            <div className="py-4 flex flex-col items-center justify-center shrink-0">
              <motion.div
                key={popKey}
                initial={{ scale: 0.94 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 18 }}
              >
                <AgentAvatar config={config} size="preview" mood="idle" trackCursor />
              </motion.div>

              <label className="mt-3 flex flex-col items-center gap-1">
                <span className="text-[11px] font-medium text-apple-tertiary">Nombre</span>
                <input
                  type="text"
                  value={config.name}
                  onChange={(e) => onChange({ name: e.target.value.slice(0, 24) })}
                  placeholder="Nombre del mini"
                  className="apple-focus w-52 text-center text-[15px] font-semibold tracking-[-0.015em] text-apple-label bg-black/[0.04] dark:bg-white/[0.08] border border-apple-hairline rounded-full px-4 py-1.5 placeholder:text-apple-tertiary"
                />
              </label>
            </div>

            {/* Segmented Tabs */}
            <div className="px-6 shrink-0">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/[0.045] dark:bg-white/[0.07] border border-apple-hairline">
                {TABS.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`apple-focus relative py-1.5 rounded-full text-[12.5px] font-medium transition-colors ${
                        active ? 'text-apple-label' : 'text-apple-secondary hover:text-apple-label'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="customizer-tab-pill"
                          transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                          className="absolute inset-0 rounded-full liquid-glass-pill -z-10"
                        />
                      )}
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tab Content */}
            <div className="flex-1 min-h-0 overflow-y-auto apple-scroll px-6 py-4">
              <AnimatePresence mode="wait">
                {tab === 'body' && (
                  <motion.div
                    key="body"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-4"
                  >
                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">
                        Forma
                      </p>
                      <div className="grid grid-cols-5 gap-1.5">
                        {SHAPES.map((item) => {
                          const active = config.shape === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ shape: item.id })}
                              className={`apple-focus py-2 px-1 rounded-[14px] text-[11.5px] font-medium border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              {item.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">
                        Color
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {FINISHES.map((finish) => {
                          const selected = config.finish === finish;
                          return (
                            <motion.button
                              key={finish}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ finish })}
                              className={`apple-focus flex items-center gap-1.5 px-2 py-2 rounded-[14px] border transition-all ${
                                selected
                                  ? 'liquid-glass-pill border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.02] dark:bg-white/[0.04] border-apple-hairline hover:border-apple-hairline-strong'
                              }`}
                            >
                              <span
                                className="w-4 h-4 rounded-full shrink-0 border border-black/10 dark:border-white/20"
                                style={{ background: FINISH_PALETTES[finish].swatch }}
                              />
                              <span className="text-[11px] font-medium text-apple-label whitespace-nowrap">
                                {FINISH_PALETTES[finish].label}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}

                {tab === 'face' && (
                  <motion.div
                    key="face"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-4"
                  >
                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">Ojos</p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {EYES.map((item) => {
                          const active = config.eyes === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ eyes: item.id })}
                              className={`apple-focus py-2 px-1 rounded-[14px] text-[12px] font-medium border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              {item.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">Boca</p>
                      <div className="grid grid-cols-5 gap-1.5">
                        {MOUTHS.map((item) => {
                          const active = config.mouth === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ mouth: item.id })}
                              className={`apple-focus py-2 px-1 rounded-[14px] text-[12px] font-medium border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              {item.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[16px] bg-black/[0.025] dark:bg-white/[0.04] border border-apple-hairline">
                      <span className="text-[12.5px] font-medium text-apple-label">
                        Rubor sutil en mejillas
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={config.blush}
                        onClick={() => patchWithPop({ blush: !config.blush })}
                        className={`apple-focus relative w-11 h-6 rounded-full transition-colors ${
                          config.blush ? 'bg-apple-accent' : 'bg-black/15 dark:bg-white/20'
                        }`}
                      >
                        <motion.span
                          layout
                          transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm ${
                            config.blush ? 'left-[22px]' : 'left-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </motion.div>
                )}

                {tab === 'style' && (
                  <motion.div
                    key="style"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-4"
                  >
                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">
                        Accesorio
                      </p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {ACCESSORIES.map((item) => {
                          const active = config.accessory === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ accessory: item.id })}
                              className={`apple-focus py-2 px-1 rounded-[14px] text-[12px] font-medium border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              {item.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">
                        Voz en llamada
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {VOICE_OPTIONS.map((item) => {
                          const active = config.voice === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={() => patchWithPop({ voice: item.id })}
                              className={`apple-focus py-2 px-3 rounded-[14px] text-left border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              <div className="text-[12.5px] font-medium text-apple-label">{item.label}</div>
                              <div className="text-[11px] text-apple-tertiary">{item.hint}</div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <p className="text-[11.5px] font-medium text-apple-secondary mb-2.5">
                        Energía de animación
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {ENERGIES.map((item) => {
                          const active = config.energy === item.id;
                          return (
                            <motion.button
                              key={item.id}
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => patchWithPop({ energy: item.id })}
                              className={`apple-focus py-2 px-2 rounded-[14px] text-[12px] font-medium border transition-all ${
                                active
                                  ? 'liquid-glass-pill text-apple-label border-apple-accent/55 ring-1 ring-apple-accent/25'
                                  : 'bg-black/[0.025] dark:bg-white/[0.04] text-apple-secondary border-apple-hairline hover:text-apple-label'
                              }`}
                            >
                              {item.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer */}
            <div className="px-6 pb-5 pt-2 shrink-0">
              <JellyButton
                onClick={onClose}
                intensity="normal"
                maxPull={10}
                pressScale={1.04}
                className="apple-focus w-full py-2.5 rounded-full bg-apple-accent text-white text-[14px] font-semibold shadow-apple-sm"
              >
                Listo
              </JellyButton>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
