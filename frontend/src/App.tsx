import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { AgentAvatar, type EmotionOverride, type GazeTarget } from './components/AgentAvatar';
import { AuthScreen } from './components/AuthScreen';
import { CharacterCustomizer } from './components/CharacterCustomizer';
import { CommandBar } from './components/CommandBar';
import { ConversationView } from './components/ConversationView';
import { ImageGenerationBackdrop } from './components/ImageGenerationCard';
import { LiveCallOverlay } from './components/LiveCallOverlay';
import { SettingsView } from './components/SettingsView';
import { type AppSection, TopBar } from './components/TopBar';
import { VoiceEnrollmentOverlay } from './components/VoiceEnrollmentOverlay';
import { useAgentSocket } from './hooks/useAgentSocket';
import { type AuthUser, useAuth } from './hooks/useAuth';
import { useCharacterConfig } from './hooks/useCharacterConfig';
import { useGeminiLiveCall } from './hooks/useGeminiLiveCall';
import { useGoogleOAuth } from './hooks/useGoogleOAuth';
import { useLocalChatHistory } from './hooks/useLocalChatHistory';
import { useLocalMemory } from './hooks/useLocalMemory';
import { usePushNotifications } from './hooks/usePushNotifications';
import { useSoundEffects } from './hooks/useSoundEffects';
import { useTheme } from './hooks/useTheme';
import { useVisualViewport } from './hooks/useVisualViewport';
import { useVoiceProfile } from './hooks/useVoiceProfile';
import { useWakeLock } from './hooks/useWakeLock';
import type { ChatAttachment, SystemStatus } from './types';
import type { VoiceProfile } from './utils/voiceprint';

function getTimeGreeting(name: string): { title: string; subtitle: string } {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 13) {
    return { title: `Buenos días, soy ${name}`, subtitle: 'Listo para empezar el día' };
  }
  if (hour >= 13 && hour < 21) {
    return { title: `Buenas tardes, soy ${name}`, subtitle: 'Toca el muñeco para personalizarlo' };
  }
  return { title: `Buenas noches, soy ${name}`, subtitle: 'En qué te ayudo antes de cerrar' };
}

function detectEmotionFromText(text: string): EmotionOverride | null {
  const t = text.toLowerCase();
  if (/(gracias|genial|perfecto|te quiero|eres el mejor|increíble|me encanta)/.test(t)) {
    return { eyes: 'happy', mouth: 'smile', blush: true };
  }
  if (/^(hola|buenas|hey|buenos días|buenas tardes|buenas noches)\b/.test(t)) {
    return { eyes: 'wink', mouth: 'smile' };
  }
  if (t.length > 85) {
    return { eyes: 'dots' };
  }
  return null;
}

function AuthenticatedWorkspace({
  user,
  onLogout,
}: {
  user: AuthUser;
  onLogout: () => void;
}) {
  const { config: character, updateConfig: updateCharacter, resetConfig: resetCharacter } =
    useCharacterConfig(user.id);
  const { memories, addMemories, clearMemories } = useLocalMemory(user.id);
  const {
    history: savedHistory,
    mergeEvents,
    appendCard,
    clearHistory,
  } = useLocalChatHistory(user.id);
  const socket = useAgentSocket();
  const viewport = useVisualViewport();
  const sounds = useSoundEffects(user.id);
  const push = usePushNotifications();
  const { voiceProfile, saveVoiceProfile, clearVoiceProfile } = useVoiceProfile(user.id);
  const googleAuth = useGoogleOAuth(user.id);

  const [section, setSection] = useState<AppSection>('chat');
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [taskInput, setTaskInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [gazeTarget, setGazeTarget] = useState<GazeTarget | null>(null);
  const [emotion, setEmotion] = useState<EmotionOverride | null>(null);
  const emotionTimerRef = useRef<number | null>(null);
  const prevStatusRef = useRef(socket.status);

  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [reloadingMcp, setReloadingMcp] = useState(false);

  // Keep screen awake automatically during live voice calls
  useWakeLock(callOpen);

  const displayName = character.name.trim() || 'Scout';
  const greeting = useMemo(() => getTimeGreeting(displayName), [displayName]);
  const hasConfigWarning = systemStatus ? !systemStatus.nvidia.configured : false;

  const flashEmotion = useCallback((override: EmotionOverride, durationMs = 3200) => {
    setEmotion(override);
    if (emotionTimerRef.current) window.clearTimeout(emotionTimerRef.current);
    emotionTimerRef.current = window.setTimeout(() => setEmotion(null), durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (emotionTimerRef.current) window.clearTimeout(emotionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (prevStatusRef.current === 'running' && socket.status === 'completed') {
      flashEmotion({ eyes: 'happy', mouth: 'smile', blush: true }, 3000);
      sounds.playReceive();
    }
    prevStatusRef.current = socket.status;
  }, [socket.status, flashEmotion, sounds]);

  const handleWebResult = useCallback(
    (task: string, resultMarkdown: string) => {
      appendCard('user', 'Búsqueda por voz', task);
      appendCard('final', 'Resultado de búsqueda', resultMarkdown);
      flashEmotion({ eyes: 'happy', blush: true }, 2800);
    },
    [appendCard, flashEmotion]
  );

  // Persist every incoming chat event strictly to this user's local storage
  useEffect(() => {
    if (socket.events.length > 0) {
      mergeEvents(socket.events);
    }
  }, [socket.events, mergeEvents]);

  const compactHistory = useMemo(
    () =>
      savedHistory.slice(-20).map((evt) => ({
        role: (evt.kind === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: evt.detail || evt.title,
      })),
    [savedHistory]
  );

  const liveCall = useGeminiLiveCall({
    assistantName: displayName,
    voice: character.voice,
    memories,
    chatHistory: compactHistory,
    voiceProfile,
    googleAccessToken: googleAuth.googleAccount?.access_token ?? '',
    onWebResult: handleWebResult,
  });

  const combinedEvents = useMemo(() => {
    const byId = new Map<string, (typeof socket.events)[number]>();
    for (const evt of savedHistory) byId.set(evt.id, evt);
    for (const evt of socket.events) byId.set(evt.id, evt);
    return Array.from(byId.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }, [socket.events, savedHistory]);

  const hasConversation = useMemo(
    () => combinedEvents.some((evt) => evt.kind === 'user'),
    [combinedEvents]
  );

  const refreshStatus = useCallback(async () => {
    try {
      const data = await api.getStatus();
      setSystemStatus(data);
    } catch {
      // ignore transient startup errors
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (socket.connected || section === 'settings') {
      refreshStatus();
    }
  }, [socket.connected, section, refreshStatus]);

  const handleRun = useCallback(async () => {
    const trimmed = taskInput.trim();
    if (!trimmed && attachments.length === 0) return;
    setCommandError(null);
    setGazeTarget(null);

    if (trimmed) {
      const detected = detectEmotionFromText(trimmed);
      if (detected) flashEmotion(detected, 3200);
    }

    const recentHistory = combinedEvents
      .filter((evt) => evt.kind === 'user' || evt.kind === 'final')
      .slice(-8)
      .map((evt) => ({
        role: (evt.kind === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: evt.detail || evt.title,
      }));

    const lastImagePrompt =
      [...combinedEvents]
        .reverse()
        .find((evt) => typeof evt.payload?.image_prompt === 'string')
        ?.payload?.image_prompt as string | undefined;

    const outgoingAttachments = attachments.map(({ preview: _preview, ...rest }) => rest);
    const googleAccessToken = await googleAuth.getValidGoogleAccessToken();

    try {
      await api.runTask({
        task: trimmed,
        active_skills: [],
        referenced_notes: [],
        memory_context: memories,
        recent_history: recentHistory,
        last_image_prompt: lastImagePrompt || '',
        attachments: outgoingAttachments,
        google_access_token: googleAccessToken,
      });
      sounds.playSend();
      setTaskInput('');
      setAttachments([]);

      if (trimmed) {
        api
          .extractMemory({ user_message: trimmed, existing_memories: memories })
          .then((res) => {
            if (res.facts?.length) addMemories(res.facts);
          })
          .catch(() => {});
      }
    } catch (err) {
      setCommandError(err instanceof Error ? err.message : 'No se pudo iniciar la tarea.');
    }
  }, [taskInput, attachments, memories, combinedEvents, addMemories, flashEmotion, sounds, googleAuth]);

  const handleStop = useCallback(async () => {
    setCommandError(null);
    try {
      await api.stopTask();
    } catch (err) {
      setCommandError(err instanceof Error ? err.message : 'No se pudo detener la tarea.');
    }
  }, []);

  const handleReloadMcp = useCallback(async () => {
    setReloadingMcp(true);
    try {
      await api.reloadMcp();
      await refreshStatus();
    } catch (err) {
      setCommandError(err instanceof Error ? err.message : 'No se pudo recargar MCP.');
    } finally {
      setReloadingMcp(false);
    }
  }, [refreshStatus]);

  const handleStartCall = useCallback(() => {
    if (!voiceProfile) {
      setEnrollOpen(true);
      return;
    }
    sounds.playCallStart();
    setCallOpen(true);
    liveCall.startCall();
  }, [voiceProfile, liveCall, sounds]);

  const handleVoiceEnrollmentComplete = useCallback(
    (profile: VoiceProfile) => {
      saveVoiceProfile(profile);
      setEnrollOpen(false);
      sounds.playCallStart();
      setCallOpen(true);
      // Small delay so LiveCallOverlay mounts cleanly after enrollment saves
      window.setTimeout(() => {
        liveCall.startCall(profile);
      }, 60);
    },
    [saveVoiceProfile, liveCall, sounds]
  );

  const handleEndCall = useCallback(() => {
    sounds.playCallEnd();
    const transcript = liveCall.endCall();
    setCallOpen(false);

    if (transcript.length >= 2) {
      api
        .summarizeCall({ transcript, assistant_name: displayName })
        .then((res) => {
          if (res.summary) {
            appendCard('user', 'Llamada finalizada', `Llamada con ${displayName}`);
            appendCard('final', 'Resumen de llamada', res.summary);
          }
        })
        .catch(() => {});

      const userSpeech = transcript
        .filter((line) => line.role === 'user')
        .map((line) => line.text)
        .join(' ')
        .trim();
      if (userSpeech) {
        api
          .extractMemory({ user_message: userSpeech, existing_memories: memories })
          .then((res) => {
            if (res.facts?.length) addMemories(res.facts);
          })
          .catch(() => {});
      }
    }
  }, [liveCall, displayName, appendCard, memories, addMemories, sounds]);

  const handleLogout = useCallback(async () => {
    try {
      await api.clearSession();
    } catch {
      // ignore if offline
    }
    onLogout();
  }, [onLogout]);

  const isGeneratingImage = useMemo(() => {
    if (section !== 'chat') return false;
    if (socket.status !== 'running' && socket.status !== 'stopping') return false;
    for (let i = combinedEvents.length - 1; i >= 0; i--) {
      const evt = combinedEvents[i];
      if (evt.kind === 'final' || evt.kind === 'error' || evt.kind === 'user') return false;
      if (evt.kind === 'thought') {
        const t = evt.title.toLowerCase();
        if (t.includes('creando imagen') || t.includes('editando imagen')) return true;
        return false;
      }
    }
    return false;
  }, [section, socket.status, combinedEvents]);

  return (
    <div
      style={
        viewport.keyboardOpen && viewport.height !== null
          ? {
              top: viewport.offsetTop,
              height: `${viewport.height}px`,
            }
          : {
              top: 0,
              bottom: 0,
            }
      }
      className="fixed left-0 right-0 w-full overflow-hidden flex flex-col bg-apple-canvas text-apple-label"
    >
      {/* Ambient Field (hidden automatically in pure black dark mode) */}
      <div className="ambient-field" aria-hidden="true">
        <div className="ambient-orb ambient-orb-1" />
        <div className="ambient-orb ambient-orb-2" />
        <div className="ambient-orb ambient-orb-3" />
      </div>

      {/* Image generation ambient top glow (Blue -> Green -> Amber -> Violet) */}
      <ImageGenerationBackdrop active={isGeneratingImage} />

      {/* Floating header: Settings/Back (left) · Mini+Name (center) · Call (right) */}
      <TopBar
        character={character}
        connected={socket.connected}
        section={section}
        hasConfigWarning={hasConfigWarning}
        gazeTarget={section === 'chat' ? gazeTarget : null}
        emotionOverride={emotion}
        onOpenCustomizer={() => setCustomizerOpen(true)}
        onToggleSection={() => setSection((prev) => (prev === 'chat' ? 'settings' : 'chat'))}
        onStartCall={handleStartCall}
      />

      <main className="relative z-10 flex-1 min-h-0 flex flex-col">
        <AnimatePresence mode="wait">
          {section === 'settings' ? (
            <motion.div
              key="settings-view"
              initial={{ opacity: 0, y: 12, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.99 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="flex-1 min-h-0 flex flex-col"
            >
              <SettingsView
                userEmail={user.email}
                character={character}
                status={systemStatus}
                memoryCount={memories.length}
                reloadingMcp={reloadingMcp}
                soundsEnabled={sounds.soundsEnabled}
                voiceProfileName={voiceProfile?.name ?? null}
                pushSupported={push.pushSupported}
                pushEnabled={push.pushEnabled}
                pushBusy={push.pushBusy}
                pushError={push.pushError}
                googleEmail={googleAuth.googleAccount?.email ?? null}
                googleConfigured={googleAuth.googleConfigured}
                googleBusy={googleAuth.googleBusy}
                googleError={googleAuth.googleError}
                onConnectGoogle={googleAuth.connectGoogle}
                onDisconnectGoogle={googleAuth.disconnectGoogle}
                onToggleSounds={sounds.toggleSounds}
                onTogglePush={push.togglePush}
                onResetVoiceProfile={clearVoiceProfile}
                onReloadMcp={handleReloadMcp}
                onClearMemory={() => {
                  clearMemories();
                  clearHistory();
                  clearVoiceProfile();
                }}
                onLogout={handleLogout}
                onOpenCustomizer={() => setCustomizerOpen(true)}
              />
            </motion.div>
          ) : !hasConversation ? (
            <motion.div
              key="hero"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95, y: -16 }}
              transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 pt-16 pb-6 select-none"
            >
              <AgentAvatar
                config={character}
                size="hero"
                mood="idle"
                emotionOverride={emotion}
                interactive
                trackCursor
                gazeTarget={gazeTarget}
                onClick={() => setCustomizerOpen(true)}
                title="Haz clic para personalizar"
              />

              <motion.h1
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08, type: 'spring', stiffness: 320, damping: 28 }}
                className="mt-5 text-[28px] sm:text-[32px] font-semibold tracking-[-0.03em] text-apple-label text-center"
              >
                {greeting.title}
              </motion.h1>

              <motion.button
                type="button"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => setCustomizerOpen(true)}
                className="apple-focus mt-3 px-3.5 py-1.5 rounded-full liquid-glass-pill text-[12px] font-medium text-apple-secondary hover:text-apple-label transition-colors"
              >
                {greeting.subtitle}
              </motion.button>
            </motion.div>
          ) : (
            <motion.div
              key="conversation"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="flex-1 min-h-0 flex flex-col"
            >
              <ConversationView
                events={combinedEvents}
                status={socket.status}
                character={character}
                onCustomizeCharacter={() => setCustomizerOpen(true)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <AnimatePresence initial={false}>
        {section === 'chat' && (
          <motion.div
            key="composer"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          >
            <CommandBar
              value={taskInput}
              onChange={setTaskInput}
              attachments={attachments}
              onAddAttachments={(items) => setAttachments((prev) => [...prev, ...items])}
              onRemoveAttachment={(id) =>
                setAttachments((prev) => prev.filter((item) => item.id !== id))
              }
              onAttachmentError={setCommandError}
              status={socket.status}
              placeholder={`Escribe a ${displayName}…`}
              keyboardOpen={viewport.keyboardOpen}
              onRun={handleRun}
              onStop={handleStop}
              onGazeChange={setGazeTarget}
              error={commandError}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <CharacterCustomizer
        open={customizerOpen}
        config={character}
        onChange={updateCharacter}
        onReset={resetCharacter}
        onClose={() => setCustomizerOpen(false)}
      />

      <VoiceEnrollmentOverlay
        open={enrollOpen}
        character={character}
        initialName={voiceProfile?.name ?? ''}
        onComplete={handleVoiceEnrollmentComplete}
        onClose={() => setEnrollOpen(false)}
      />

      <LiveCallOverlay
        open={callOpen}
        character={character}
        callState={liveCall.callState}
        muted={liveCall.muted}
        speakerOn={liveCall.speakerOn}
        videoMode={liveCall.videoMode}
        videoStream={liveCall.videoStream}
        searchingTask={liveCall.searchingTask}
        error={liveCall.error}
        audioLevel={liveCall.audioLevel}
        voiceSource={liveCall.voiceSource}
        durationSeconds={liveCall.durationSeconds}
        speakerName={voiceProfile?.name ?? null}
        speakerMatched={liveCall.speakerMatched}
        onToggleSpeaker={liveCall.toggleSpeaker}
        onToggleMute={liveCall.toggleMute}
        onToggleCamera={liveCall.toggleCamera}
        onToggleScreen={liveCall.toggleScreen}
        onEndCall={handleEndCall}
      />
    </div>
  );
}

export default function App() {
  useTheme();
  const auth = useAuth();

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {!auth.user ? (
          <motion.div
            key="auth-screen"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <AuthScreen
              error={auth.error}
              submitting={auth.submitting}
              onLogin={auth.login}
              onRegister={auth.register}
              onClearError={auth.clearError}
            />
          </motion.div>
        ) : (
          <motion.div
            key={auth.user.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <AuthenticatedWorkspace user={auth.user} onLogout={auth.logout} />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
