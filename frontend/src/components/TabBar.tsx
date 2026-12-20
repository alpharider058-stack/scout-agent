import { motion } from 'framer-motion';
import { MessageCircle, Settings } from 'lucide-react';

export type AppSection = 'chat' | 'settings';

interface TabBarProps {
  active: AppSection;
  hasWarning?: boolean;
  onChange: (section: AppSection) => void;
}

export function TabBar({ active, hasWarning = false, onChange }: TabBarProps) {
  return (
    <nav
      aria-label="Secciones"
      style={{
        paddingBottom: 'max(10px, calc(env(safe-area-inset-bottom, 0px) - 12px))',
      }}
      className="relative z-30 flex items-center justify-center pt-0.5 shrink-0"
    >
      <div className="liquid-glass-pill p-1 rounded-full flex items-center gap-1">
        {/* Section 1: Chat */}
        <button
          type="button"
          onClick={() => onChange('chat')}
          aria-current={active === 'chat' ? 'page' : undefined}
          className={`apple-focus relative h-9 px-4 rounded-full flex items-center gap-2 text-[13px] font-medium transition-colors ${
            active === 'chat' ? 'text-apple-label' : 'text-apple-secondary hover:text-apple-label'
          }`}
        >
          {active === 'chat' && (
            <motion.span
              layoutId="section-pill"
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              className="absolute inset-0 rounded-full bg-black/[0.06] dark:bg-white/[0.14] border border-white/40 dark:border-white/15 -z-10"
            />
          )}
          <MessageCircle className="w-4 h-4 stroke-[1.9]" />
          <span>Chat</span>
        </button>

        {/* Section 2: Settings icon */}
        <button
          type="button"
          onClick={() => onChange('settings')}
          aria-label="Configuración"
          aria-current={active === 'settings' ? 'page' : undefined}
          title="Configuración"
          className={`apple-focus relative h-9 w-11 rounded-full flex items-center justify-center transition-colors ${
            active === 'settings' ? 'text-apple-label' : 'text-apple-secondary hover:text-apple-label'
          }`}
        >
          {active === 'settings' && (
            <motion.span
              layoutId="section-pill"
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              className="absolute inset-0 rounded-full bg-black/[0.06] dark:bg-white/[0.14] border border-white/40 dark:border-white/15 -z-10"
            />
          )}
          <Settings className="w-[17px] h-[17px] stroke-[1.9]" />
          {hasWarning && (
            <span className="absolute top-1.5 right-2.5 w-1.5 h-1.5 rounded-full bg-[#FF9500]" />
          )}
        </button>
      </div>
    </nav>
  );
}
