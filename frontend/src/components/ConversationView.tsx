import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef } from 'react';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import type { AgentEvent, AgentStatus } from '../types';
import { AgentAvatar, type AvatarMood } from './AgentAvatar';
import { CleanMarkdown, stripRawSymbols } from './CleanMarkdown';

interface ConversationTurn {
  id: string;
  userText: string;
  userTime: string;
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
      current = {
        id: evt.id,
        userText: evt.detail || evt.title,
        userTime: evt.timestamp,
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
  // Once finished (final answer or stopped/errored), hide mini & status completely
  if (turn.finalEvent) return null;
  if (!isLatest || (globalStatus !== 'running' && globalStatus !== 'stopping')) {
    return null;
  }

  const last = turn.steps[turn.steps.length - 1];
  if (!last || last.kind === 'thought') {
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

function TurnItem({
  turn,
  isLatest,
  globalStatus,
  character,
}: {
  turn: ConversationTurn;
  isLatest: boolean;
  globalStatus: AgentStatus;
  character: CharacterConfig;
}) {
  const workingState = resolveWorkingState(turn, isLatest, globalStatus);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
      className="space-y-3.5"
    >
      {/* User Prompt Bubble (solid gray + crisp white text in dark mode) */}
      <div className="flex justify-end">
        <div className="msg-surface max-w-[82%] sm:max-w-[70%] rounded-[22px] rounded-br-[8px] px-4 py-2.5 text-[14.5px] leading-[1.5]">
          {turn.userText}
        </div>
      </div>

      {/* Live Working Indicator — COMPLETELY disappears once response completes */}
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

      {/* Final Answer Card — solid gray with pure white text, zero mini, zero process drawer */}
      {turn.finalEvent && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="w-full"
        >
          <div className="msg-surface rounded-[24px] px-5 py-4 sm:px-6 sm:py-5">
            <CleanMarkdown content={turn.finalEvent.detail} />
          </div>
        </motion.div>
      )}

      {/* Clean Error Card if failed with no final answer */}
      {!turn.finalEvent && turn.errorEvent && !workingState && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full"
        >
          <div className="msg-surface rounded-[20px] px-5 py-3.5 text-[13.5px] text-[#FF453A]">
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
  const turns = useMemo(() => buildTurns(events), [events]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, status, events.length]);

  return (
    <div
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 104px)' }}
      className="flex-1 min-h-0 overflow-y-auto apple-scroll chat-scroll-mask px-4 sm:px-6 pb-3"
    >
      <div className="mx-auto w-full max-w-[760px] min-h-full flex flex-col justify-end space-y-5">
        {turns.map((turn, idx) => (
          <TurnItem
            key={turn.id}
            turn={turn}
            isLatest={idx === turns.length - 1}
            globalStatus={status}
            character={character}
          />
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
