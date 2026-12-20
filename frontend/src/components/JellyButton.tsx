import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'framer-motion';
import { type CSSProperties, type ReactNode, useCallback, useRef } from 'react';

interface JellyButtonProps {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  title?: string;
  ariaLabel?: string;
  /** Maximum rubber-band pull distance in px when dragging finger. */
  maxPull?: number;
  /** Slight scale inflate while held/pressed. */
  pressScale?: number;
  /** Set true on primary pills/buttons that want extra-noticeable jelly bounce. */
  intensity?: 'subtle' | 'normal' | 'bouncy';
  type?: 'button' | 'submit' | 'reset';
  preventMouseDownFocus?: boolean;
}

const SPRING_PRESETS = {
  subtle: { stiffness: 460, damping: 18, mass: 0.6 },
  normal: { stiffness: 400, damping: 14, mass: 0.65 },
  bouncy: { stiffness: 360, damping: 11, mass: 0.7 },
};

/** Soft asymptotic rubber-band curve so dragging feels like elastic liquid gelatin. */
function rubberBand(offset: number, max: number): number {
  const abs = Math.abs(offset);
  const damped = (abs * max) / (abs + max * 1.4);
  return Math.sign(offset) * damped;
}

/**
 * Tactile iOS-style Liquid Glass jelly button:
 * - Inflates slightly and lights up with a finger-tracking specular sheen on press
 * - Stretches elastically in the drag direction (60fps, zero React re-renders)
 * - Springs back with organic gelatin wobble on release
 */
export function JellyButton({
  children,
  onClick,
  disabled = false,
  className = '',
  style,
  title,
  ariaLabel,
  maxPull = 12,
  pressScale = 1.09,
  intensity = 'normal',
  type = 'button',
  preventMouseDownFocus = false,
}: JellyButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);

  const springCfg = SPRING_PRESETS[intensity];

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawScaleX = useMotionValue(1);
  const rawScaleY = useMotionValue(1);
  const glowOpacity = useMotionValue(0);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);

  const x = useSpring(rawX, springCfg);
  const y = useSpring(rawY, springCfg);
  const scaleX = useSpring(rawScaleX, springCfg);
  const scaleY = useSpring(rawScaleY, springCfg);
  const sheenOpacity = useSpring(glowOpacity, { stiffness: 320, damping: 28 });

  const sheenBg = useMotionTemplate`radial-gradient(circle at ${glowX}% ${glowY}%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.0) 68%)`;

  const reset = useCallback(() => {
    originRef.current = null;
    draggingRef.current = false;
    rawX.set(0);
    rawY.set(0);
    rawScaleX.set(1);
    rawScaleY.set(1);
    glowOpacity.set(0);
  }, [rawX, rawY, rawScaleX, rawScaleY, glowOpacity]);

  const updatePointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = ref.current;
      if (!el || !originRef.current) return;

      const rect = el.getBoundingClientRect();
      const px = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const py = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
      glowX.set(Math.max(0, Math.min(100, px)));
      glowY.set(Math.max(0, Math.min(100, py)));

      const dx = clientX - originRef.current.x;
      const dy = clientY - originRef.current.y;
      const pullX = rubberBand(dx, maxPull);
      const pullY = rubberBand(dy, maxPull);

      rawX.set(pullX);
      rawY.set(pullY);

      // Directional squash & stretch proportional to pull vector
      const magX = Math.abs(pullX) / maxPull;
      const magY = Math.abs(pullY) / maxPull;
      const stretchX = pressScale + magX * 0.14 - magY * 0.08;
      const stretchY = pressScale + magY * 0.14 - magX * 0.08;
      rawScaleX.set(stretchX);
      rawScaleY.set(stretchY);
    },
    [maxPull, pressScale, glowX, glowY, rawX, rawY, rawScaleX, rawScaleY]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (preventMouseDownFocus) e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    originRef.current = { x: e.clientX, y: e.clientY };
    draggingRef.current = true;
    glowOpacity.set(1);

    // Initial tactile squish-inflate on touch
    rawScaleX.set(pressScale + 0.03);
    rawScaleY.set(pressScale - 0.03);

    const rect = e.currentTarget.getBoundingClientRect();
    glowX.set(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100);
    glowY.set(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100);

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(6);
      } catch {
        // ignore
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current || disabled) return;
    updatePointer(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    if (disabled) return;
    reset();
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
      onMouseDown={preventMouseDownFocus ? (e) => e.preventDefault() : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        if (draggingRef.current) return;
        reset();
      }}
      style={{
        ...style,
        x,
        y,
        scaleX,
        scaleY,
        touchAction: 'none',
      }}
      className={`relative overflow-hidden will-change-transform ${className}`}
    >
      {/* Dynamic finger-tracking liquid specular highlight */}
      <motion.span
        aria-hidden="true"
        style={{
          background: sheenBg,
          opacity: sheenOpacity,
        }}
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
      />
      <span className="relative z-10 flex items-center justify-center gap-[inherit] w-full h-full">
        {children}
      </span>
    </motion.button>
  );
}
