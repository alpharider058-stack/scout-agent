import { motion } from 'framer-motion';
import { Bell, Calendar, HardDrive, LogOut, Mail, Mic, Palette, Plug, RefreshCw, Smartphone, Trash2, User, Volume2 } from 'lucide-react';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import type { SystemStatus } from '../types';
import { AgentAvatar } from './AgentAvatar';
import { JellyButton } from './JellyButton';

interface SettingsViewProps {
  userEmail: string;
  character: CharacterConfig;
  status: SystemStatus | null;
  memoryCount: number;
  reloadingMcp: boolean;
  soundsEnabled: boolean;
  voiceProfileName?: string | null;
  pushSupported: boolean;
  pushEnabled: boolean;
  pushBusy: boolean;
  pushError: string | null;
  googleEmail?: string | null;
  googleConfigured: boolean;
  googleBusy: boolean;
  googleError: string | null;
  onConnectGoogle: () => void;
  onDisconnectGoogle: () => void;
  onToggleSounds: () => void;
  onTogglePush: () => void;
  onResetVoiceProfile: () => void;
  onReloadMcp: () => void;
  onClearMemory: () => void;
  onLogout: () => void;
  onOpenCustomizer: () => void;
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${
        ok
          ? 'bg-[#248A3D]/[0.12] dark:bg-[#30D158]/[0.18] text-[#248A3D] dark:text-[#30D158]'
          : 'bg-[#FF9500]/[0.14] dark:bg-[#FF9F0A]/[0.18] text-[#B25E09] dark:text-[#FF9F0A]'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          ok ? 'bg-[#248A3D] dark:bg-[#30D158]' : 'bg-[#FF9500] dark:bg-[#FF9F0A]'
        }`}
      />
      {label}
    </span>
  );
}

export function SettingsView({
  userEmail,
  character,
  status,
  memoryCount,
  reloadingMcp,
  soundsEnabled,
  voiceProfileName = null,
  pushSupported,
  pushEnabled,
  pushBusy,
  pushError,
  googleEmail = null,
  googleConfigured,
  googleBusy,
  googleError,
  onConnectGoogle,
  onDisconnectGoogle,
  onToggleSounds,
  onTogglePush,
  onResetVoiceProfile,
  onReloadMcp,
  onClearMemory,
  onLogout,
  onOpenCustomizer,
}: SettingsViewProps) {
  const displayName = character.name.trim() || 'Scout';

  return (
    <div
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 104px)' }}
      className="flex-1 min-h-0 overflow-y-auto apple-scroll chat-scroll-mask px-4 sm:px-6 pb-8"
    >
      <div className="mx-auto w-full max-w-[600px] space-y-4">
        <div className="px-1 pb-1">
          <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-apple-label">
            Configuración
          </h1>
          <p className="text-[13.5px] text-apple-secondary mt-0.5">
            Personaliza tu compañero y tus herramientas MCP.
          </p>
        </div>

        {/* Customize Companion */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.99 }}
          onClick={onOpenCustomizer}
          className="apple-focus w-full rounded-[24px] msg-surface p-5 flex items-center justify-between gap-4 text-left hover:brightness-[1.06] transition-all"
        >
          <div className="flex items-center gap-3.5">
            <AgentAvatar config={character} size="header" mood="idle" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-apple-label">{displayName}</h2>
              <p className="text-[12.5px] text-apple-secondary">
                Cambiar nombre, forma, color, expresión y animaciones
              </p>
            </div>
          </div>
          <span className="h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-apple-label flex items-center gap-1.5 shrink-0">
            <Palette className="w-3.5 h-3.5" />
            <span>Editar</span>
          </span>
        </motion.button>

        {/* Subtle Sounds & Push Notifications */}
        <section className="rounded-[24px] msg-surface p-5 space-y-4">
          {/* Sonidos suaves */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[12px] bg-white/[0.08] text-apple-label flex items-center justify-center">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14.5px] font-semibold text-apple-label">
                  Sonidos suaves
                </h2>
                <p className="text-[12.5px] text-apple-secondary">
                  Tonos discretos al enviar, responder y llamar
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundsEnabled}
              onClick={onToggleSounds}
              className={`apple-focus relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                soundsEnabled ? 'bg-apple-accent' : 'bg-white/20'
              }`}
            >
              <motion.span
                layout
                transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm ${
                  soundsEnabled ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          <div className="border-t border-apple-hairline" />

          {/* Reconocimiento de voz */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[12px] bg-[#30D158]/[0.14] text-[#30D158] flex items-center justify-center">
                <Mic className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14.5px] font-semibold text-apple-label">
                  Reconocimiento de voz
                </h2>
                <p className="text-[12.5px] text-apple-secondary">
                  {voiceProfileName
                    ? `Voz registrada como ${voiceProfileName}`
                    : 'Se pedirá al iniciar la próxima llamada'}
                </p>
              </div>
            </div>
            {voiceProfileName && (
              <JellyButton
                onClick={onResetVoiceProfile}
                intensity="subtle"
                className="apple-focus h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-apple-label shrink-0"
              >
                Repetir
              </JellyButton>
            )}
          </div>

          <div className="border-t border-apple-hairline" />

          {/* Notificaciones Push */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[12px] bg-[#FF9500]/[0.15] text-[#FF9F0A] flex items-center justify-center">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[14.5px] font-semibold text-apple-label">
                    Notificaciones push
                  </h2>
                  <p className="text-[12.5px] text-apple-secondary">
                    {pushSupported
                      ? 'Avisar al terminar búsquedas en segundo plano'
                      : 'Añade la app a la pantalla de inicio para usarlas'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pushEnabled}
                disabled={!pushSupported || pushBusy}
                onClick={onTogglePush}
                className={`apple-focus relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-40 ${
                  pushEnabled ? 'bg-apple-accent' : 'bg-white/20'
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm ${
                    pushEnabled ? 'left-[22px]' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
            {pushError && (
              <p className="text-[12px] text-[#FF453A] pl-12">{pushError}</p>
            )}
          </div>
        </section>

        {/* Connected Accounts (Per-User OAuth MCP: Google Gmail · Calendar · Drive) */}
        <section className="rounded-[24px] msg-surface p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-semibold text-apple-label">
                Google Workspace
              </h2>
              <p className="text-[12.5px] text-apple-secondary truncate">
                {googleEmail
                  ? `Conectado como ${googleEmail}`
                  : googleConfigured
                    ? 'Gmail, Calendar y Drive · solo en tu dispositivo'
                    : 'Configura GOOGLE_OAUTH_CLIENT_ID y SECRET en el servidor'}
              </p>
            </div>
            {googleEmail ? (
              <JellyButton
                onClick={onDisconnectGoogle}
                intensity="subtle"
                className="apple-focus h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-[#FF453A] shrink-0"
              >
                Desconectar
              </JellyButton>
            ) : (
              <JellyButton
                onClick={onConnectGoogle}
                disabled={googleBusy || !googleConfigured}
                intensity="bouncy"
                className="apple-focus h-8 px-3.5 rounded-full bg-white text-black text-[12px] font-semibold shrink-0 disabled:opacity-40"
              >
                {googleBusy ? 'Abriendo…' : 'Conectar'}
              </JellyButton>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] text-[11.5px] text-white/80">
              <Mail className="w-3.5 h-3.5" />
              Gmail
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] text-[11.5px] text-white/80">
              <Calendar className="w-3.5 h-3.5" />
              Calendar
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] text-[11.5px] text-white/80">
              <HardDrive className="w-3.5 h-3.5" />
              Drive
            </span>
            {googleEmail && <StatusPill ok label="Activo" />}
          </div>
          {googleError && (
            <p className="text-[12px] text-[#FF453A]">{googleError}</p>
          )}
        </section>

        {/* Device-local Private Memory (zero PC/server storage) */}
        <section className="rounded-[24px] msg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[12px] bg-[#0A84FF]/[0.14] text-[#0A84FF] flex items-center justify-center">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14.5px] font-semibold text-apple-label">
                  Memoria en este dispositivo
                </h2>
                <p className="text-[12.5px] text-apple-secondary">
                  {memoryCount === 0
                    ? 'Sin recuerdos guardados aún'
                    : `${memoryCount} ${memoryCount === 1 ? 'recuerdo guardado' : 'recuerdos guardados'} solo aquí`}
                </p>
              </div>
            </div>
            {memoryCount > 0 && (
              <JellyButton
                onClick={onClearMemory}
                intensity="normal"
                maxPull={10}
                pressScale={1.08}
                className="apple-focus h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-[#FF453A] flex items-center gap-1.5"
              >
                <Trash2 className="w-3 h-3" />
                <span>Borrar</span>
              </JellyButton>
            )}
          </div>
        </section>

        {/* MCP Servers */}
        <section className="rounded-[24px] msg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[12px] bg-[#248A3D]/[0.12] dark:bg-[#30D158]/[0.18] text-[#248A3D] dark:text-[#30D158] flex items-center justify-center">
                <Plug className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14.5px] font-semibold text-apple-label">Herramientas MCP</h2>
                <p className="text-[12.5px] text-apple-secondary">
                  {status
                    ? `${status.mcp.connected_count}/${status.mcp.server_count} conectados · ${status.mcp.total_tools} activas`
                    : '—'}
                </p>
              </div>
            </div>
            <JellyButton
              onClick={onReloadMcp}
              disabled={reloadingMcp}
              intensity="normal"
              maxPull={10}
              pressScale={1.08}
              className="apple-focus h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-apple-label flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${reloadingMcp ? 'animate-spin' : ''}`} />
              <span>Recargar</span>
            </JellyButton>
          </div>

          {status?.mcp.servers && status.mcp.servers.length > 0 && (
            <div className="mt-4 pt-3.5 border-t border-apple-hairline space-y-2.5">
              {status.mcp.servers.map((srv) => (
                <div key={srv.name} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-medium text-apple-label truncate">{srv.name}</span>
                  <StatusPill
                    ok={srv.status === 'connected'}
                    label={srv.status === 'connected' ? `${srv.tools_count} tools` : 'Error'}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active Account & Sign Out */}
        <section className="rounded-[24px] msg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-[12px] bg-white/[0.08] text-apple-label flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-semibold text-apple-label">Cuenta</h2>
                <p className="text-[12.5px] text-apple-secondary truncate">{userEmail}</p>
              </div>
            </div>
            <JellyButton
              onClick={onLogout}
              intensity="normal"
              maxPull={10}
              pressScale={1.08}
              className="apple-focus h-8 px-3 rounded-full liquid-glass-pill text-[12px] font-medium text-apple-label flex items-center gap-1.5 shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Salir</span>
            </JellyButton>
          </div>
        </section>
      </div>
    </div>
  );
}
