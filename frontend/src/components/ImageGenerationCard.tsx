import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef } from 'react';

/**
 * Full-width ambient top wash that smoothly cycles through the video's
 * Blue -> Green -> Olive/Amber -> Magenta/Violet hues while an image generates,
 * then gently dissolves back to pure black on completion.
 */
export function ImageGenerationBackdrop({ active }: { active: boolean }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="img-gen-backdrop"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none fixed inset-x-0 top-0 z-[1] h-[64vh] overflow-hidden"
        >
          {/* Multi-layer GPU-composited hue cross-fade (silky 60fps on iOS Safari) */}
          <div className="img-gen-glow img-gen-glow-blue" />
          <div className="img-gen-glow img-gen-glow-green" />
          <div className="img-gen-glow img-gen-glow-amber" />
          <div className="img-gen-glow img-gen-glow-violet" />
          {/* Soft fade into pure #000000 below */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.18) 38%, rgba(0,0,0,0.72) 72%, #000000 100%)',
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Rounded-square dark canvas featuring the exact diagonal sweeping wave
 * and chromatic halftone micro-dot shimmer from the reference animation.
 */
export function ImageGenerationCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 320;
    let height = 320;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const startTime = performance.now();

    const draw = (now: number) => {
      const t = (now - startTime) * 0.001; // seconds

      // Pure charcoal-black base
      ctx.fillStyle = '#121212';
      ctx.fillRect(0, 0, width, height);

      // Slowly oscillating diagonal light field parameters
      const sweep1 = Math.sin(t * 0.85) * 0.42;
      const sweep2 = Math.cos(t * 0.62 + 1.1) * 0.36;
      const phaseHue = (t * 0.22) % 1;

      // Soft ambient underlying diagonal ribbon glow (under the halftone dots)
      const grad1 = ctx.createLinearGradient(0, 0, width, height);
      const c1 = Math.max(0.05, Math.min(0.95, 0.5 + sweep1 * 0.72));
      grad1.addColorStop(0, 'rgba(0,0,0,0)');
      grad1.addColorStop(Math.max(0, c1 - 0.36), 'rgba(20,20,22,0)');
      grad1.addColorStop(Math.max(0, c1 - 0.12), 'rgba(135,138,146,0.16)');
      grad1.addColorStop(c1, 'rgba(215,218,224,0.22)');
      grad1.addColorStop(Math.min(1, c1 + 0.14), 'rgba(120,124,132,0.14)');
      grad1.addColorStop(Math.min(1, c1 + 0.38), 'rgba(0,0,0,0)');
      ctx.fillStyle = grad1;
      ctx.fillRect(0, 0, width, height);

      // Halftone micro-dot matrix with chromatic RGB prism fringe along the wave crest
      const spacing = width < 260 ? 5.2 : 5.8;
      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;
      const invW = 1 / width;
      const invH = 1 / height;

      // Gentle cyclic tint for subtle iridescent fringe on the brightest crest
      const tintR = 0.5 + 0.5 * Math.sin(phaseHue * Math.PI * 2);
      const tintG = 0.5 + 0.5 * Math.sin((phaseHue + 0.33) * Math.PI * 2);
      const tintB = 0.5 + 0.5 * Math.sin((phaseHue + 0.66) * Math.PI * 2);

      for (let r = 0; r < rows; r++) {
        const y = r * spacing;
        const ny = y * invH;
        const rowOffset = r % 2 === 0 ? 0 : spacing * 0.5;

        for (let c = 0; c < cols; c++) {
          const x = c * spacing + rowOffset;
          const nx = x * invW;

          // Curved diagonal coordinate for the primary & secondary liquid bands
          const warp = Math.sin(nx * 3.4 - ny * 2.2 + t * 0.7) * 0.095;
          const d1 = nx * 0.74 + ny * 0.67 + warp - (0.72 + sweep1 * 0.45);
          const band1 = Math.exp(-(d1 * d1) / 0.045);

          const warp2 = Math.cos(nx * 2.5 + ny * 3.1 - t * 0.55) * 0.085;
          const d2 = nx * 0.58 - ny * 0.81 + warp2 - (-0.12 + sweep2 * 0.38);
          const band2 = Math.exp(-(d2 * d2) / 0.075) * 0.52;

          // Subtle breathing pulse on top of the wave
          const intensity = Math.min(1, band1 * 0.92 + band2 * 0.68);
          if (intensity < 0.045) continue;

          // Edge fade so dots melt softly into the rounded border
          const edgeX = Math.min(nx, 1 - nx);
          const edgeY = Math.min(ny, 1 - ny);
          const edgeFade = Math.min(1, Math.min(edgeX, edgeY) / 0.14);
          const v = intensity * edgeFade;
          if (v < 0.04) continue;

          // Chromatic fringe strongest right along the bright leading slope
          const slope = Math.exp(-((d1 - 0.11) * (d1 - 0.11)) / 0.008) * edgeFade;
          const cr = Math.min(255, Math.round(218 + slope * (28 * tintR + 12) - (1 - v) * 40));
          const cg = Math.min(255, Math.round(218 + slope * (24 * tintG + 4) - (1 - v) * 40));
          const cb = Math.min(255, Math.round(224 + slope * (30 * tintB + 14) - (1 - v) * 32));

          // Dot size swells gracefully along the wave crest
          const radius = 0.62 + v * (spacing * 0.31);
          const alpha = Math.min(0.9, v * 0.72);

          ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft dark inner vignette (matches the recessed dark frame feel in the video)
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        width * 0.24,
        width * 0.5,
        height * 0.5,
        width * 0.74,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(0.74, 'rgba(0,0,0,0.22)');
      vig.addColorStop(1, 'rgba(0,0,0,0.72)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full max-w-[340px] sm:max-w-[380px] aspect-square overflow-hidden rounded-[28px] bg-[#121212] ring-1 ring-white/[0.06] shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
      aria-label="Generando imagen"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </motion.div>
  );
}

/**
 * Dreamy mist/blur dissolve reveal when a newly generated image arrives,
 * matching the final luminous unfurling transition from the video.
 */
export function GeneratedImageReveal({
  src,
  alt,
  animateReveal,
  onClick,
}: {
  src: string;
  alt: string;
  animateReveal: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="apple-focus relative block w-full max-w-[340px] sm:max-w-[380px] aspect-square overflow-hidden rounded-[28px] bg-[#121212] ring-1 ring-white/[0.08] cursor-zoom-in shadow-[0_18px_50px_rgba(0,0,0,0.48)]"
      aria-label="Ampliar imagen"
    >
      <motion.img
        src={src}
        alt={alt}
        initial={
          animateReveal
            ? {
                opacity: 0.15,
                scale: 1.07,
                filter: 'blur(26px) brightness(1.42) saturate(0.72)',
              }
            : false
        }
        animate={{
          opacity: 1,
          scale: 1,
          filter: 'blur(0px) brightness(1) saturate(1)',
        }}
        transition={
          animateReveal
            ? {
                duration: 1.15,
                ease: [0.22, 1, 0.36, 1],
              }
            : { duration: 0 }
        }
        className="block w-full h-full object-cover"
      />
      {/* Luminous misty halo that parts and evaporates on reveal */}
      {animateReveal && (
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 0.85, scale: 0.9 }}
          animate={{ opacity: 0, scale: 1.28 }}
          transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 54%, rgba(255,255,255,0.42) 0%, rgba(235,245,255,0.22) 38%, rgba(0,0,0,0.55) 85%)',
          }}
        />
      )}
    </button>
  );
}
