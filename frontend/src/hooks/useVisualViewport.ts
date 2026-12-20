import { useEffect, useState } from 'react';

export interface VisualViewportState {
  height: number | null;
  offsetTop: number;
  keyboardOpen: boolean;
}

/**
 * Tracks the real visible viewport on iOS Safari / standalone PWAs & Android Chrome
 * so the app shell stays locked directly above the soft keyboard like a native iOS app.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    height: null,
    offsetTop: 0,
    keyboardOpen: false,
  });

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let baselineHeight = Math.max(window.innerHeight, vv.height);

    const sync = () => {
      // Update baseline when rotated or when viewport expands
      if (vv.height > baselineHeight - 40) {
        baselineHeight = Math.max(window.innerHeight, vv.height);
      }

      const delta = baselineHeight - vv.height;
      const keyboardOpen = delta > 120;

      // Prevent iOS Safari from leaving the outer document offset/scrolled
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }

      setState({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
        keyboardOpen,
      });
    };

    const handleOrientation = () => {
      window.setTimeout(() => {
        baselineHeight = Math.max(window.innerHeight, vv.height);
        sync();
      }, 250);
    };

    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', handleOrientation);

    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', handleOrientation);
    };
  }, []);

  return state;
}
