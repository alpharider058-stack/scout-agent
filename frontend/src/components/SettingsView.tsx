import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  Calendar,
  ChevronRight,
  HardDrive,
  LayoutGrid,
  LogOut,
  Mail,
  Mic,
  Plug,
  RefreshCw,
  Search,
  Smartphone,
  User,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CharacterConfig } from '../hooks/useCharacterConfig';
import type { SystemStatus } from '../types';
import { AgentAvatar } from './AgentAvatar';
import { JellyButton } from './JellyButton';

type SettingsSubPage = 'root' | 'account' | 'apps';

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
  onBack: () => void;
}

const IOS_PUSH_EASE = [0.32, 0.72, 0, 1] as const;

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

/** Stacked miniature service icons mirroring the video's Apps row cluster. */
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
  onBack,
}: SettingsViewProps) {
  const displayName = character.name.trim() || 'Scout';
  const userInitial = (userEmail.trim().charAt(0) || 'A').toUpperCase();
  const [subPage, setSubPage] = useState<SettingsSubPage>('root');
  const [appQuery, setAppQuery] = useState('');

  const connectedAppsCount = (googleEmail ? 1 : 0) + (status?.mcp.connected_count ?? 0);

  const showGoogleInSearch = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    if (!q) return true;
    return 'google workspace gmail calendar drive correo calendario archivos'.includes(q);
  }, [appQuery]);

  const filteredServers = useMemo(() => {
    const list = status?.mcp.servers ?? [];
    const q = appQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => s.name.toLowerCase().includes(q));
  }, [status?.mcp.servers, appQuery]);

  const showMcpInSearch = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    if (!q) return true;
    return 'mcp servidores herramientas tools'.includes(q) || filteredServers.length > 0;
  }, [appQuery, filteredServers.length]);

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden">
      {/* Root Settings Screen (own native header — zero mini companion floating above Settings) */}
      <motion.div
        animate={
          subPage === 'root'
            ? { x: '0%', opacity: 1, scale: 1 }
            : { x: '-22%', opacity: 0.42, scale: 0.985 }
        }
        transition={{ duration: 0.34, ease: IOS_PUSH_EASE }}
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        className="absolute inset-0 overflow-y-auto apple-scroll px-4 sm:px-6 pb-8"
      >
        <div className="mx-auto w-full max-w-[540px]">
          <div className="relative flex items-center justify-center h-11 mb-4">
            <JellyButton
              onClick={onBack}
              ariaLabel="Volver al chat"
              intensity="subtle"
              className="apple-focus !absolute left-0 w-10 h-10 rounded-full glass-circle-btn flex items-center justify-center text-white"
            >
              <ArrowLeft className="w-[18px] h-[18px] stroke-[1.9]" />
            </JellyButton>
            <h1 className="text-[17px] font-semibold tracking-[-0.015em] text-white">
              Configuración
            </h1>
          </div>
        </div>
        <div className="mx-auto w-full max-w-[540px] space-y-3.5">
          {/* Profile / Companion Hero Card */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={onOpenCustomizer}
            className="apple-focus w-full rounded-[26px] ios-group-card px-4 py-4 flex items-center justify-between gap-3.5 text-left active:bg-[#252528] transition-colors"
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

          {/* Grouped Navigation & Controls Card (mirrors reference inset list) */}
          <section className="rounded-[26px] ios-group-card overflow-hidden">
            {/* Apps (pushes Apps sub-screen with Google + MCP) */}
            <button
              type="button"
              onClick={() => setSubPage('apps')}
              className="apple-focus w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#252528] transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <LayoutGrid className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
                <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                  Apps
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <GoogleAppsCluster active={Boolean(googleEmail)} />
                <ChevronRight className="w-[16px] h-[16px] text-[#636366]" />
              </div>
            </button>

            <div className="ml-[51px] border-t border-white/[0.07]" />

            {/* Cuenta (pushes Account sub-screen) */}
            <button
              type="button"
              onClick={() => setSubPage('account')}
              className="apple-focus w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-[#252528] transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <User className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
                <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                  Cuenta
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 max-w-[52%]">
                <span className="text-[14px] text-[#8E8E93] truncate">{userEmail}</span>
                <ChevronRight className="w-[16px] h-[16px] text-[#636366] shrink-0" />
              </div>
            </button>

            <div className="ml-[51px] border-t border-white/[0.07]" />

            {/* Reconocimiento de voz */}
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Mic className="w-[21px] h-[21px] text-white stroke-[1.7] shrink-0" />
                <span className="text-[16px] font-normal tracking-[-0.01em] text-white truncate">
                  Voz reconocida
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
          </section>

          {/* Summary Row Card (compact status count) */}
          <section className="rounded-[26px] ios-group-card overflow-hidden">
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
          </section>
        </div>
      </motion.div>

      {/* Pushed Sub-Screens (native iOS slide from right!) */}
      <AnimatePresence>
        {subPage === 'account' && (
          <motion.div
            key="subpage-account"
            initial={{ x: '100%' }}
            animate={{ x: '0%' }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.34, ease: IOS_PUSH_EASE }}
            style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
            className="absolute inset-0 z-30 bg-[#09090B] flex flex-col overflow-y-auto apple-scroll px-4 sm:px-6 pb-8"
          >
            {/* Native Sub-page Header */}
            <div className="relative flex items-center justify-center h-11 mb-5 shrink-0">
              <JellyButton
                onClick={() => setSubPage('root')}
                ariaLabel="Volver"
                intensity="subtle"
                className="apple-focus !absolute left-0 w-10 h-10 rounded-full glass-circle-btn flex items-center justify-center text-white"
              >
                <ArrowLeft className="w-[18px] h-[18px] stroke-[1.9]" />
              </JellyButton>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-white">
                Cuenta
              </h2>
            </div>

            <div className="mx-auto w-full max-w-[540px] space-y-5">
              {/* Centered Initial Avatar (mirrors video Account screen) */}
              <div className="flex flex-col items-center gap-2.5 py-2">
                <div className="w-[74px] h-[74px] rounded-full bg-[#2C7DF7] flex items-center justify-center text-[30px] font-semibold text-white shadow-lg">
                  {userInitial}
                </div>
                <p className="text-[13.5px] text-[#8E8E93]">{userEmail}</p>
              </div>

              {/* Account Details Card */}
              <section className="rounded-[26px] ios-group-card overflow-hidden">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[15.5px] text-white">Correo</span>
                  <span className="text-[14.5px] text-[#8E8E93] truncate max-w-[65%]">
                    {userEmail}
                  </span>
                </div>
                <div className="mx-4 border-t border-white/[0.07]" />
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[15.5px] text-white">Compañero</span>
                  <button
                    type="button"
                    onClick={onOpenCustomizer}
                    className="inline-flex items-center gap-1 text-[14.5px] text-[#8E8E93]"
                  >
                    <span>{displayName}</span>
                    <ChevronRight className="w-4 h-4 text-[#636366]" />
                  </button>
                </div>
                <div className="mx-4 border-t border-white/[0.07]" />
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[15.5px] text-white">Almacenamiento</span>
                  <span className="text-[14px] text-[#8E8E93]">Solo en este dispositivo</span>
                </div>
              </section>

              {/* Sign Out & Clear Card */}
              <section className="rounded-[26px] ios-group-card overflow-hidden">
                <button
                  type="button"
                  onClick={onLogout}
                  className="apple-focus w-full px-4 py-3.5 flex items-center gap-3 text-left active:bg-[#252528] transition-colors"
                >
                  <LogOut className="w-[19px] h-[19px] text-[#FF453A] stroke-[1.8]" />
                  <span className="text-[15.5px] font-medium text-[#FF453A]">
                    Cerrar sesión
                  </span>
                </button>
                {memoryCount > 0 && (
                  <>
                    <div className="mx-4 border-t border-white/[0.07]" />
                    <button
                      type="button"
                      onClick={onClearMemory}
                      className="apple-focus w-full px-4 py-3.5 text-left text-[15.5px] text-[#FF453A] active:bg-[#252528] transition-colors"
                    >
                      Borrar datos locales
                    </button>
                  </>
                )}
              </section>
            </div>
          </motion.div>
        )}

        {subPage === 'apps' && (
          <motion.div
            key="subpage-apps"
            initial={{ x: '100%' }}
            animate={{ x: '0%' }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.34, ease: IOS_PUSH_EASE }}
            style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
            className="absolute inset-0 z-30 bg-[#09090B] flex flex-col overflow-y-auto apple-scroll px-4 sm:px-6 pb-8"
          >
            {/* Native Sub-page Header */}
            <div className="relative flex items-center justify-center h-11 mb-4 shrink-0">
              <JellyButton
                onClick={() => setSubPage('root')}
                ariaLabel="Volver"
                intensity="subtle"
                className="apple-focus !absolute left-0 w-10 h-10 rounded-full glass-circle-btn flex items-center justify-center text-white"
              >
                <ArrowLeft className="w-[18px] h-[18px] stroke-[1.9]" />
              </JellyButton>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-white">
                Apps
              </h2>
            </div>

            <div className="mx-auto w-full max-w-[540px] space-y-4">
              {/* Search bar mirroring video Apps screen */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={appQuery}
                  onChange={(e) => setAppQuery(e.target.value)}
                  placeholder="Buscar aplicaciones"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-[#1C1C1E] text-[15px] text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-1 focus:ring-white/20"
                />
              </div>

              {/* Connected count pill card */}
              <div className="rounded-[24px] ios-group-card px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <GoogleAppsCluster active={Boolean(googleEmail)} />
                  <div>
                    <p className="text-[15px] font-medium text-white">Apps conectadas</p>
                    <p className="text-[12.5px] text-[#8E8E93]">
                      {connectedAppsCount} {connectedAppsCount === 1 ? 'app' : 'apps'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Apps list */}
              <section className="space-y-2.5">
                {showGoogleInSearch && (
                  <div className="rounded-[24px] ios-group-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-[12px] bg-[#262629] flex items-center justify-center shrink-0">
                          <Mail className="w-5 h-5 text-white stroke-[1.75]" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[15.5px] font-semibold text-white">
                            Google Workspace
                          </h3>
                          <p className="text-[13px] text-[#8E8E93] leading-snug mt-0.5">
                            {googleEmail
                              ? `Conectado como ${googleEmail}`
                              : googleConfigured
                                ? 'Consulta Gmail, Calendar y Drive desde el chat o en llamada.'
                                : 'Configura GOOGLE_OAUTH_CLIENT_ID y SECRET en Render.'}
                          </p>
                        </div>
                      </div>
                      {googleEmail ? (
                        <JellyButton
                          onClick={onDisconnectGoogle}
                          intensity="subtle"
                          className="apple-focus h-8 px-3.5 rounded-full ios-action-pill text-[12.5px] font-medium text-[#FF453A] shrink-0"
                        >
                          Salir
                        </JellyButton>
                      ) : (
                        <JellyButton
                          onClick={onConnectGoogle}
                          disabled={googleBusy || !googleConfigured}
                          intensity="bouncy"
                          className="apple-focus h-8 px-3.5 rounded-full ios-action-pill text-[12.5px] font-medium shrink-0 disabled:opacity-40"
                        >
                          {googleBusy ? 'Abriendo…' : 'Conectar'}
                        </JellyButton>
                      )}
                    </div>
                    {googleError && (
                      <p className="text-[12px] text-[#FF453A]">{googleError}</p>
                    )}
                  </div>
                )}

                {showMcpInSearch && (
                  <div className="rounded-[24px] ios-group-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-[12px] bg-[#262629] flex items-center justify-center shrink-0">
                          <Plug className="w-5 h-5 text-white stroke-[1.75]" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[15.5px] font-semibold text-white">
                            Servidores MCP
                          </h3>
                          <p className="text-[13px] text-[#8E8E93] mt-0.5">
                            {status
                              ? `${status.mcp.connected_count}/${status.mcp.server_count} conectados · ${status.mcp.total_tools} herramientas`
                              : 'Sin servidores configurados'}
                          </p>
                        </div>
                      </div>
                      <JellyButton
                        onClick={onReloadMcp}
                        disabled={reloadingMcp}
                        intensity="subtle"
                        className="apple-focus h-8 px-3 rounded-full ios-action-pill text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${reloadingMcp ? 'animate-spin' : ''}`} />
                        <span>Recargar</span>
                      </JellyButton>
                    </div>

                    {filteredServers.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.07] space-y-2">
                        {filteredServers.map((srv) => (
                          <div
                            key={srv.name}
                            className="flex items-center justify-between gap-2 text-[13px]"
                          >
                            <span className="text-white/85 truncate">{srv.name}</span>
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
                )}
              </section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
