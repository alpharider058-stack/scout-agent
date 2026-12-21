import { motion } from 'framer-motion';
import {
  Bell,
  Calendar,
  ChevronRight,
  HardDrive,
  LogOut,
  Mail,
  Mic,
  Plug,
  RefreshCw,
  Smartphone,
  Volume2,
} from 'lucide-react';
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

function ToggleSwitch({
  checked,
  disabled = false,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className={`apple-focus relative w-[46px] h-[27px] rounded-full transition-colors shrink-0 disabled:opacity-40 ${
        checked ? 'bg-[#30D158]' : 'bg-white/[0.16]'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 34 }}
        className={`absolute top-[2.5px] w-[22px] h-[22px] rounded-full bg-white shadow-sm ${
          checked ? 'left-[21.5px]' : 'left-[2.5px]'
        }`}
      />
    </button>
  );
}

/** Stacked miniature service icons mirroring the clean reference app cluster. */
function GoogleAppsCluster({ active }: { active: boolean }) {
  return (
    <div className="flex items-center -space-x-1.5 shrink-0" aria-hidden="true">
      <span
        className={`w-[22px] h-[22px] rounded-[7px] flex items-center justify-center ring-1 ring-[#1C1C1E] ${
          active ? 'bg-[#EA4335] text-white' : 'bg-[#2C2C2E] text-white/80'
        }`}
      >
        <Mail className="w-3 h-3 stroke-[2.2]" />
      </span>
      <span
        className={`w-[22px] h-[22px] rounded-[7px] flex items-center justify-center ring-1 ring-[#1C1C1E] ${
          active ? 'bg-[#2C7DF7] text-white' : 'bg-[#323234] text-white/80'
        }`}
      >
        <Calendar className="w-3 h-3 stroke-[2.2]" />
      </span>
      <span
        className={`w-[22px] h-[22px] rounded-[7px] flex items-center justify-center ring-1 ring-[#1C1C1E] ${
          active ? 'bg-[#30D158] text-white' : 'bg-[#3A3A3C] text-white/80'
        }`}
      >
        <HardDrive className="w-3 h-3 stroke-[2.2]" />
      </span>
    </div>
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
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 96px)' }}
      className="flex-1 min-h-0 overflow-y-auto apple-scroll chat-scroll-mask px-4 sm:px-6 pb-8"
    >
      <div className="mx-auto w-full max-w-[540px] space-y-3.5">
        {/* Profile / Companion Card (mirrors clean avatar + name + email + chevron card) */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.99 }}
          onClick={onOpenCustomizer}
          className="apple-focus w-full rounded-[26px] ios-group-card px-4 py-4 flex items-center justify-between gap-3.5 text-left active:bg-[#232325] transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="shrink-0 flex items-center justify-center">
              <AgentAvatar config={character} size="header" mood="idle" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-white leading-tight truncate">
                {displayName}
              </h2>
              <p className="text-[13.5px] text-[#8E8E93] mt-0.5 truncate">
                {userEmail}
              </p>
            </div>
          </div>
          <ChevronRight className="w-[18px] h-[18px] text-[#636366] shrink-0" />
        </motion.button>

        {/* Google Workspace OAuth Card */}
        <section className="rounded-[26px] ios-group-card overflow-hidden">
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-white">
                Google Workspace
              </h3>
              <p className="text-[12.5px] text-[#8E8E93] truncate mt-0.5">
                {googleEmail
                  ? googleEmail
                  : googleConfigured
                    ? 'Gmail, Calendar y Drive'
                    : 'Configura OAuth en el servidor'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <GoogleAppsCluster active={Boolean(googleEmail)} />
              {googleEmail ? (
                <JellyButton
                  onClick={onDisconnectGoogle}
                  intensity="subtle"
                  className="apple-focus h-8 px-3.5 rounded-full ios-action-pill text-[13px] font-medium text-[#FF453A]"
                >
                  Salir
                </JellyButton>
              ) : (
                <JellyButton
                  onClick={onConnectGoogle}
                  disabled={googleBusy || !googleConfigured}
                  intensity="bouncy"
                  className="apple-focus h-8 px-4 rounded-full ios-action-pill text-[13.5px] font-medium disabled:opacity-40"
                >
                  {googleBusy ? 'Abriendo…' : 'Conectar'}
                </JellyButton>
              )}
            </div>
          </div>
          {googleError && (
            <div className="px-4 pb-3 text-[12px] text-[#FF453A]">{googleError}</div>
          )}
        </section>

        {/* Main Grouped Settings Card (monochrome outline icons + indented hairlines) */}
        <section className="rounded-[26px] ios-group-card overflow-hidden">
          {/* Reconocimiento de voz */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <Mic className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
              <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                Reconocimiento de voz
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[14px] text-[#8E8E93]">
                {voiceProfileName || 'Pendiente'}
              </span>
              {voiceProfileName && (
                <JellyButton
                  onClick={onResetVoiceProfile}
                  intensity="subtle"
                  className="apple-focus h-7 px-3 rounded-full ios-action-pill text-[12.5px] font-medium"
                >
                  Repetir
                </JellyButton>
              )}
            </div>
          </div>

          <div className="ml-[51px] border-t border-white/[0.07]" />

          {/* Sonidos suaves */}
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <Volume2 className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
              <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                Sonidos suaves
              </span>
            </div>
            <ToggleSwitch checked={soundsEnabled} onToggle={onToggleSounds} />
          </div>

          <div className="ml-[51px] border-t border-white/[0.07]" />

          {/* Notificaciones push */}
          <div className="px-4 py-3 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Bell className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
                <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                  Notificaciones push
                </span>
              </div>
              <ToggleSwitch
                checked={pushEnabled}
                disabled={!pushSupported || pushBusy}
                onToggle={onTogglePush}
              />
            </div>
            {pushError && (
              <p className="pl-[35px] text-[12px] text-[#FF453A]">{pushError}</p>
            )}
          </div>

          <div className="ml-[51px] border-t border-white/[0.07]" />

          {/* Memoria local */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <Smartphone className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
              <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                Memoria local
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[14px] text-[#8E8E93] tabular-nums">
                {memoryCount === 0
                  ? 'Vacía'
                  : `${memoryCount} ${memoryCount === 1 ? 'dato' : 'datos'}`}
              </span>
              {memoryCount > 0 && (
                <JellyButton
                  onClick={onClearMemory}
                  intensity="subtle"
                  className="apple-focus h-7 px-3 rounded-full ios-action-pill text-[12.5px] font-medium text-[#FF453A]"
                >
                  Borrar
                </JellyButton>
              )}
            </div>
          </div>

          <div className="ml-[51px] border-t border-white/[0.07]" />

          {/* Herramientas MCP */}
          <div className="px-4 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Plug className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
                <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                  Servidores MCP
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[14px] text-[#8E8E93] tabular-nums">
                  {status
                    ? `${status.mcp.connected_count}/${status.mcp.server_count}`
                    : '—'}
                </span>
                <JellyButton
                  onClick={onReloadMcp}
                  disabled={reloadingMcp}
                  intensity="subtle"
                  className="apple-focus h-7 px-3 rounded-full ios-action-pill text-[12.5px] font-medium flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${reloadingMcp ? 'animate-spin' : ''}`} />
                  <span>Recargar</span>
                </JellyButton>
              </div>
            </div>

            {status?.mcp.servers && status.mcp.servers.length > 0 && (
              <div className="pl-[35px] space-y-1.5 pt-1">
                {status.mcp.servers.map((srv) => (
                  <div
                    key={srv.name}
                    className="flex items-center justify-between gap-2 text-[13px]"
                  >
                    <span className="text-white/80 truncate">{srv.name}</span>
                    <span
                      className={`text-[12px] font-medium ${
                        srv.status === 'connected' ? 'text-[#30D158]' : 'text-[#FF9F0A]'
                      }`}
                    >
                      {srv.status === 'connected' ? `${srv.tools_count} tools` : 'Error'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Sign Out Card */}
        <section className="rounded-[26px] ios-group-card overflow-hidden">
          <button
            type="button"
            onClick={onLogout}
            className="apple-focus w-full px-4 py-3.5 flex items-center gap-3.5 text-left active:bg-[#232325] transition-colors"
          >
            <LogOut className="w-[21px] h-[21px] text-[#FF453A] stroke-[1.7] shrink-0" />
            <span className="text-[16px] font-normal tracking-[-0.01em] text-[#FF453A]">
              Cerrar sesión
            </span>
          </button>
        </section>
      </div>
    </div>
  );
}
