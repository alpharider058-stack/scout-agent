import { motion } from 'framer-motion';
import { ArrowUp, Square } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import type { AgentStatus } from '../types';
import type { GazeTarget } from './AgentAvatar';

interface CommandBarProps {
  value: string;
  onChange: (value: string) => void;
  status: AgentStatus;
  placeholder?: string;
  keyboardOpen?: boolean;
  onRun: () => void;
  onStop: () => void;
  onGazeChange?: (target: GazeTarget | null) => void;
  error?: string | null;
}

/**
 * Computes exact viewport (clientX, clientY) of the textarea caret so the
 * companion avatar's eyes follow the exact letters being typed.
 */
function measureCaretViewportPosition(el: HTMLTextAreaElement): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  const mirror = document.createElement('div');

  const props = [
    'boxSizing',
    'width',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'fontStyle',
    'fontVariant',
    'fontWeight',
    'fontSize',
    'lineHeight',
    'fontFamily',
    'letterSpacing',
    'textTransform',
    'wordBreak',
    'overflowWrap',
  ] as const;

  for (const prop of props) {
    mirror.style[prop] = style[prop];
  }

  mirror.style.position = 'fixed';
  mirror.style.left = '-9999px';
  mirror.style.top = '0';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.pointerEvents = 'none';

  const caret = el.selectionStart ?? el.value.length;
  mirror.textContent = el.value.slice(0, caret);
  const marker = document.createElement('span');
  marker.textContent = el.value.slice(caret, caret + 1) || '.';
  mirror.appendChild(marker);

  document.body.appendChild(mirror);
  const mRect = marker.getBoundingClientRect();
  const hostRect = mirror.getBoundingClientRect();
  document.body.removeChild(mirror);

  const relX = mRect.left - hostRect.left;
  const relY = mRect.top - hostRect.top - el.scrollTop + mRect.height / 2;

  return {
    x: rect.left + Math.max(0, Math.min(rect.width, relX)),
    y: rect.top + Math.max(0, Math.min(rect.height, relY)),
  };
}

export function CommandBar({
  value,
  onChange,
  status,
  placeholder = 'Pregunta lo que necesites…',
  keyboardOpen = false,
  onRun,
  onStop,
  onGazeChange,
  error,
}: CommandBarProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const pulseRef = useRef(0);
  const isRunning = status === 'running' || status === 'stopping';

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  const emitCaretGaze = useCallback(
    (bumpPulse = false) => {
      if (!onGazeChange) return;
      const el = textareaRef.current;
      if (!el) return;
      if (bumpPulse) pulseRef.current += 1;
      const pos = measureCaretViewportPosition(el);
      onGazeChange({
        x: pos.x,
        y: pos.y,
        typing: true,
        pulse: pulseRef.current,
      });
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        onGazeChange(null);
      }, 1700);
    },
    [onGazeChange]
  );

  useEffect(() => {
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isRunning && value.trim()) {
        onGazeChange?.(null);
        onRun();
        if (window.navigator.maxTouchPoints > 0) {
          textareaRef.current?.blur();
        }
      }
      return;
    }
    requestAnimationFrame(() => emitCaretGaze(false));
  };

  return (
    <div
      style={{
        paddingBottom: keyboardOpen ? '8px' : '6px',
      }}
      className="relative z-20 shrink-0 px-4 sm:px-6 pt-1.5"
    >
      <div className="mx-auto w-full max-w-[760px]">
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-2.5 px-4 py-2 rounded-[16px] liquid-glass-subtle border-[#D70015]/25 text-[12.5px] text-[#D70015] dark:text-[#FF453A] text-center"
          >
            {error}
          </motion.div>
        )}

        <div className="liquid-glass rounded-[30px] pl-5 pr-2 py-2 flex items-end gap-2 transition-all focus-within:ring-2 focus-within:ring-apple-accent/25">
          <textarea
            ref={textareaRef}
            rows={1}
            enterKeyHint="send"
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              requestAnimationFrame(() => emitCaretGaze(true));
            }}
            onClick={() => emitCaretGaze(false)}
            onFocus={() => {
              if (window.scrollY !== 0) window.scrollTo(0, 0);
              if (value.length > 0) emitCaretGaze(false);
            }}
            onBlur={() => {
              if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
              onGazeChange?.(null);
              window.setTimeout(() => {
                if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
              }, 60);
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="flex-1 resize-none bg-transparent py-2 text-[16px] leading-[1.4] text-apple-label placeholder:text-apple-tertiary focus:outline-none apple-scroll"
          />

          {isRunning ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onStop}
              disabled={status === 'stopping'}
              aria-label="Detener"
              className="apple-focus shrink-0 w-10 h-10 rounded-full bg-[#D70015] dark:bg-[#FF453A] text-white flex items-center justify-center shadow-apple-sm hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onGazeChange?.(null);
                onRun();
                if (window.navigator.maxTouchPoints > 0) {
                  textareaRef.current?.blur();
                }
              }}
              disabled={!value.trim()}
              aria-label="Enviar"
              className="apple-focus shrink-0 w-10 h-10 rounded-full bg-apple-accent text-white flex items-center justify-center shadow-apple-sm hover:opacity-95 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              <ArrowUp className="w-5 h-5 stroke-[2.3]" />
            </motion.button>
          )}
        </div>
      </div>
    </div>
  );
}
