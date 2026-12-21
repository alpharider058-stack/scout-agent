import { AnimatePresence, motion } from 'framer-motion';
import { AudioLines, Download, FileText, Film, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import type { AgentEvent, AgentStatus } from '../types';
import { AgentAvatar, type AvatarMood } from './AgentAvatar';
import { CleanMarkdown, stripRawSymbols } from './CleanMarkdown';
import { GeneratedImageReveal, ImageGenerationCanvas } from './ImageGenerationCard';

interface TurnAttachment {
  id: string;
  name: string;
  mime_type: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  size: number;
  preview?: string;
}

interface ConversationTurn {
  id: string;
  userText: string;
  userTime: string;
  attachments: TurnAttachment[];
  steps: AgentEvent[];
  finalEvent: AgentEvent | null;
  errorEvent: AgentEvent | null;
}

interface ConversationViewProps {
  events: AgentEvent[];
  status: AgentStatus;
  character: CharacterConfig;
  onCustomizeCharacter: () => void;
}

function buildTurns(events: AgentEvent[]): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  let current: ConversationTurn | null = null;

  for (const evt of events) {
    if (evt.kind === 'user') {
      const rawAtts = Array.isArray(evt.payload?.attachments)
        ? (evt.payload!.attachments as TurnAttachment[])
        : [];
      current = {
        id: evt.id,
        userText: evt.detail || (rawAtts.length > 0 ? '' : evt.title),
        userTime: evt.timestamp,
        attachments: rawAtts,
        steps: [],
        finalEvent: null,
        errorEvent: null,
      };
      turns.push(current);
      continue;
    }

    if (!current) continue;

    if (evt.kind === 'final') {
      current.finalEvent = evt;
      continue;
    }
    if (evt.kind === 'error') {
      current.errorEvent = evt;
      current.steps.push(evt);
      continue;
    }
    if (evt.kind === 'thought' || evt.kind === 'browser' || evt.kind === 'mcp' || evt.kind === 'obsidian') {
      current.steps.push(evt);
    }
  }

  return turns;
}

function resolveWorkingState(
  turn: ConversationTurn,
  isLatest: boolean,
  globalStatus: AgentStatus
): { label: string; mood: AvatarMood } | null {
  if (turn.finalEvent) return null;
  if (!isLatest || (globalStatus !== 'running' && globalStatus !== 'stopping')) {
    return null;
  }

  const last = turn.steps[turn.steps.length - 1];
  if (!last || last.kind === 'thought') {
    const t = last?.title?.toLowerCase() || '';
    if (t.includes('editando imagen')) {
      return { label: 'Editando imagen…', mood: 'thinking' };
    }
    if (t.includes('creando imagen')) {
      return { label: 'Creando imagen…', mood: 'thinking' };
    }
    if (t.includes('consultando google')) {
      return { label: 'Consultando Google…', mood: 'searching' };
    }
    if (t.includes('analizando archivo')) {
      return { label: 'Analizando archivo…', mood: 'thinking' };
    }
    return { label: 'Pensando…', mood: 'thinking' };
  }
  if (last.kind === 'browser') {
    const t = last.title.toLowerCase();
    if (t.includes('search') || t.includes('navigate') || t.includes('find') || t.includes('extract')) {
      return { label: 'Buscando…', mood: 'searching' };
    }
    return { label: 'Navegando…', mood: 'searching' };
  }
  if (last.kind === 'mcp') {
    return { label: 'Consultando herramientas…', mood: 'searching' };
  }
  return { label: 'Procesando…', mood: 'thinking' };
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function TurnItem({
  turn,
  isLatest,
  showTimestamp,
  globalStatus,
  character,
  onOpenImage,
}: {
  turn: ConversationTurn;
  isLatest: boolean;
  showTimestamp: boolean;
  globalStatus: AgentStatus;
  character: CharacterConfig;
  onOpenImage: (src: string) => void;
}) {
  const workingState = resolveWorkingState(turn, isLatest, globalStatus);
  const isGeneratingImage =
    workingState?.label === 'Creando imagen…' || workingState?.label === 'Editando imagen…';
  const generatedImage =
    typeof turn.finalEvent?.payload?.image === 'string'
      ? (turn.finalEvent.payload.image as string)
      : null;
  const hasTable = Boolean(turn.finalEvent?.detail && /\n\|.+\|/.test(`\n${turn.finalEvent.detail}`));

  // Track whether this turn transitioned live from generating -> image ready
  // so history items loaded on startup stay crisp without replaying the reveal.
  const wasGeneratingRef = useRef(false);
  if (isGeneratingImage) {
    wasGeneratingRef.current = true;
  }
  const shouldAnimateReveal = Boolean(generatedImage && wasGeneratingRef.current);
  const clockLabel = showTimestamp ? formatClock(turn.userTime) : '';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
      className="space-y-2.5"
    >
      {/* Subtle centered timestamp divider (matches iMessage / reference app) */}
      {clockLabel && (
        <div className="pt-1 pb-1.5 text-center">
          <span className="text-[11.5px] font-medium text-[#8E8E93] tabular-nums">
            {clockLabel}
          </span>
        </div>
      )}

      {/* User Prompt Bubble (iOS blue capsule) + Attachments */}
      <div className="flex flex-col items-end gap-1.5">
        {turn.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2 max-w-[85%] sm:max-w-[72%]">
            {turn.attachments.map((att, idx) =>
              att.kind === 'image' && att.preview ? (
                <button
                  key={att.id || `${att.name}-${idx}`}
                  type="button"
                  onClick={() => onOpenImage(att.preview!)}
                  className="apple-focus block overflow-hidden rounded-[20px] bg-[#1C1C1E] cursor-zoom-in"
                  aria-label={`Ampliar ${att.name}`}
                >
                  <img
                    src={att.preview}
                    alt={att.name}
                    className="max-w-[200px] max-h-[200px] object-cover block"
                  />
                </button>
              ) : (
                <div
                  key={att.id || `${att.name}-${idx}`}
                  className="user-bubble rounded-[18px] px-3.5 py-2 flex items-center gap-2 max-w-[220px]"
                >
                  {att.kind === 'video' ? (
                    <Film className="w-4 h-4 text-white/90 shrink-0" />
                  ) : att.kind === 'audio' ? (
                    <AudioLines className="w-4 h-4 text-white/90 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-white/90 shrink-0" />
                  )}
                  <span className="text-[13px] font-medium text-white truncate">{att.name}</span>
                </div>
              ),
            )}
          </div>
        )}
        {turn.userText && (
          <div className="user-bubble max-w-[82%] sm:max-w-[70%] rounded-[22px] rounded-br-[6px] px-4 py-2.5 text-[15.5px] leading-[1.38] tracking-[-0.008em]">
            {turn.userText}
          </div>
        )}
        {isLatest && turn.finalEvent && (
          <span className="pr-1 text-[11px] font-medium text-[#8E8E93] leading-none">
            Leído
          </span>
        )}
      </div>

      {/* Live Working Indicator — completely disappears once response completes */}
      <AnimatePresence initial={false}>
        {workingState && (
          <motion.div
            key="working-indicator"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className="flex items-center gap-2.5 py-1 pl-1"
          >
            <AgentAvatar config={character} size="mini" mood={workingState.mood} />
            <AnimatePresence mode="wait">
              <motion.span
                key={workingState.label}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.16 }}
                className="text-[13.5px] font-medium tracking-[-0.01em] liquid-shimmer"
              >
                {workingState.label}
              </motion.span>
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live image generation placeholder canvas (diagonal halftone wave) */}
      <AnimatePresence initial={false}>
        {isGeneratingImage && !generatedImage && (
          <ImageGenerationCanvas key="img-gen-canvas" />
        )}
      </AnimatePresence>

      {/* Final Answer Bubble (matte dark graphite, iMessage rounded corner) */}
      {turn.finalEvent && (
        <motion.div
          initial={generatedImage ? { opacity: 1 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="flex justify-start"
        >
          {generatedImage ? (
            <div className="space-y-2 max-w-full">
              <GeneratedImageReveal
                src={generatedImage}
                alt={turn.userText}
                animateReveal={shouldAnimateReveal}
                onClick={() => onOpenImage(generatedImage)}
              />
              {turn.finalEvent.detail && (
                <p className="px-1.5 text-[13.5px] text-[#8E8E93]">
                  {turn.finalEvent.detail}
                </p>
              )}
            </div>
          ) : (
            <div
              className={`assistant-bubble rounded-[22px] rounded-bl-[6px] px-4 py-3 sm:px-5 sm:py-3.5 ${
                hasTable ? 'w-full' : 'max-w-[88%] sm:max-w-[78%]'
              }`}
            >
              <CleanMarkdown content={turn.finalEvent.detail} />
            </div>
          )}
        </motion.div>
      )}

      {/* Clean Error Card if failed with no final answer */}
      {!turn.finalEvent && turn.errorEvent && !workingState && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full"
        >
          <div className="assistant-bubble inline-block max-w-[88%] rounded-[22px] rounded-bl-[6px] px-4 py-3 text-[14.5px] text-[#FF453A]">
            {stripRawSymbols(turn.errorEvent.detail)}
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

export function ConversationView({
  events,
  status,
  character,
}: ConversationViewProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const didInitialScrollRef = useRef(false);
  const turns = useMemo(() => buildTurns(events), [events]);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  useEffect(() => {
    const behavior: ScrollBehavior = didInitialScrollRef.current ? 'smooth' : 'auto';
    didInitialScrollRef.current = true;
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, [turns.length, status, events.length]);

  const handleDownload = (src: string) => {
    const a = document.createElement('a');
    a.href = src;
    a.download = `scout-${Date.now()}.jpg`;
    a.click();
  };

  return (
    <>
      <div
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 104px)' }}
        className="flex-1 min-h-0 overflow-y-auto apple-scroll chat-scroll-mask px-4 sm:px-6 pb-3"
      >
        <div className="mx-auto w-full max-w-[760px] min-h-full flex flex-col justify-end space-y-4">
          {turns.map((turn, idx) => {
            const prev = idx > 0 ? turns[idx - 1] : null;
            const showTimestamp =
              !prev ||
              Math.abs(new Date(turn.userTime).getTime() - new Date(prev.userTime).getTime()) >
                3 * 60 * 1000;
            return (
              <TurnItem
                key={turn.id}
                turn={turn}
                isLatest={idx === turns.length - 1}
                showTimestamp={showTimestamp}
                globalStatus={status}
                character={character}
                onOpenImage={setPreviewImage}
              />
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Tap-to-zoom Fullscreen Image Preview (portal breaks out of header stacking context) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {previewImage && (
              <motion.div
                role="dialog"
                aria-modal="true"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setPreviewImage(null)}
                style={{
                  paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)',
                  paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
                }}
                className="fixed inset-0 z-[9999] bg-black/95 flex flex-col items-center justify-between px-4"
              >
                <div
                  className="relative z-20 w-full flex items-center justify-end gap-2.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => handleDownload(previewImage)}
                    aria-label="Descargar imagen"
                    className="w-11 h-11 rounded-full bg-[#2C2C2E] border border-white/15 text-white flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <Download className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewImage(null)}
                    aria-label="Cerrar"
                    className="w-11 h-11 rounded-full bg-[#2C2C2E] border border-white/15 text-white flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <X className="w-[18px] h-[18px]" />
                  </button>
                </div>
                <div className="relative z-0 flex-1 min-h-0 w-full flex items-center justify-center py-4">
                  <motion.img
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.94, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    src={previewImage}
                    alt="Vista ampliada"
                    onClick={(e) => e.stopPropagation()}
                    className="max-w-full max-h-full rounded-[20px] object-contain"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
