import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_CHARACTER } from '../hooks/useCharacterConfig';
import { AgentAvatar } from './AgentAvatar';
import { JellyButton } from './JellyButton';

interface AuthScreenProps {
  error: string | null;
  submitting: boolean;
  onLogin: (email: string, password: string) => Promise<boolean>;
  onRegister: (email: string, password: string) => Promise<boolean>;
  onClearError: () => void;
}

type AuthMode = 'login' | 'register';

export function AuthScreen({
  error,
  submitting,
  onLogin,
  onRegister,
  onClearError,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'login') {
      await onLogin(email, password);
    } else {
      await onRegister(email, password);
    }
  };

  return (
    <div
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 24px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
      }}
      className="fixed inset-0 w-full h-full bg-black text-white flex flex-col items-center justify-center px-6 overflow-y-auto apple-scroll"
    >
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        className="w-full max-w-[380px] flex flex-col items-center"
      >
        {/* Minimal Brand Companion */}
        <AgentAvatar
          config={{ ...DEFAULT_CHARACTER, finish: 'pearl', shape: 'orb', eyes: 'pills' }}
          size="preview"
          mood="idle"
          trackCursor
        />

        <h1 className="mt-4 text-[26px] font-semibold tracking-[-0.03em] text-white">
          Scout
        </h1>
        <p className="mt-1 text-[13.5px] text-[#A1A1A6] text-center">
          Tus datos y conversaciones se guardan solo en tu dispositivo.
        </p>

        {/* Segmented Mode Switcher */}
        <div className="mt-7 w-full grid grid-cols-2 gap-1 p-1 rounded-full bg-[#1C1C1E] border border-white/[0.08]">
          {(['login', 'register'] as AuthMode[]).map((item) => {
            const active = mode === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => switchMode(item)}
                className={`apple-focus relative py-2 rounded-full text-[13px] font-medium transition-colors ${
                  active ? 'text-white' : 'text-[#A1A1A6] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="auth-mode-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-[#2C2C2E] border border-white/10 -z-0"
                  />
                )}
                <span className="relative z-10">
                  {item === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-5 w-full space-y-3">
          <div className="relative flex items-center rounded-[18px] bg-[#1C1C1E] border border-white/[0.08] focus-within:border-white/25 transition-colors">
            <Mail className="w-4 h-4 text-[#8E8E93] ml-4 shrink-0" />
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) onClearError();
              }}
              placeholder="Correo electrónico"
              className="w-full bg-transparent px-3 py-3.5 text-[16px] text-white placeholder:text-[#6E6E73] focus:outline-none"
            />
          </div>

          <div className="relative flex items-center rounded-[18px] bg-[#1C1C1E] border border-white/[0.08] focus-within:border-white/25 transition-colors">
            <Lock className="w-4 h-4 text-[#8E8E93] ml-4 shrink-0" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) onClearError();
              }}
              placeholder="Contraseña"
              className="w-full bg-transparent px-3 py-3.5 text-[16px] text-white placeholder:text-[#6E6E73] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              className="mr-3 p-1.5 rounded-full text-[#8E8E93] hover:text-white transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {error && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="text-[12.5px] text-[#FF453A] px-2 pt-0.5 text-center"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>

          <div className="pt-2">
            <JellyButton
              type="submit"
              disabled={submitting || !email.trim() || !password}
              intensity="bouncy"
              maxPull={10}
              pressScale={1.04}
              className="apple-focus w-full py-3.5 rounded-full bg-white text-black text-[15px] font-semibold disabled:opacity-35 transition-opacity"
            >
              {submitting
                ? 'Un momento…'
                : mode === 'login'
                  ? 'Entrar'
                  : 'Crear cuenta'}
            </JellyButton>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
