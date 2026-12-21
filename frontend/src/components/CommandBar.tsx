import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  AudioLines,
  FileText,
  Film,
  Image as ImageIcon,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentStatus, AttachmentKind, ChatAttachment } from '../types';
import type { GazeTarget } from './AgentAvatar';
import { JellyButton } from './JellyButton';

const MAX_ATTACHMENTS = 4;
const MAX_FILE_BYTES = 18 * 1024 * 1024; // 18 MB inline limit

interface CommandBarProps {
  value: string;
  onChange: (value: string) => void;
  attachments: ChatAttachment[];
  onAddAttachments: (items: ChatAttachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  onAttachmentError?: (msg: string | null) => void;
  status: AgentStatus;
  placeholder?: string;
  keyboardOpen?: boolean;
  onRun: () => void;
  onStop: () => void;
  onGazeChange?: (target: GazeTarget | null) => void;
  error?: string | null;
}

function classifyKind(mime: string, name: string): AttachmentKind {
  const m = mime.toLowerCase();
  const n = name.toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (/\.(png|jpe?g|webp|gif|heic|heif)$/i.test(n)) return 'image';
  if (/\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(n)) return 'video';
  if (/\.(mp3|wav|m4a|ogg|aac|flac|opus)$/i.test(n)) return 'audio';
  return 'file';
}

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const n = file.name.toLowerCase();
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.mp4')) return 'video/mp4';
  if (n.endsWith('.mov')) return 'video/quicktime';
  if (n.endsWith('.webm')) return 'video/webm';
  if (n.endsWith('.mp3')) return 'audio/mpeg';
  if (n.endsWith('.m4a')) return 'audio/mp4';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (n.endsWith('.ogg')) return 'audio/ogg';
  if (n.endsWith('.pdf')) return 'application/pdf';
  if (n.endsWith('.md')) return 'text/markdown';
  if (n.endsWith('.txt')) return 'text/plain';
  if (n.endsWith('.csv')) return 'text/csv';
  if (n.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

async function compressLargeImageIfNeeded(file: File, mime: string): Promise<{ dataUrl: string; size: number; mime: string }> {
  // Only compress large JPEG/PNG/WEBP camera photos so mobile uploads fly
  const compressible = mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
  if (!compressible || file.size <= 2.2 * 1024 * 1024) {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, size: file.size, mime };
  }

  try {
    const bitmapUrl = await readFileAsDataUrl(file);
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('decode failed'));
      img.src = bitmapUrl;
    });
    const maxDim = 1920;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: bitmapUrl, size: file.size, mime };
    ctx.drawImage(img, 0, 0, w, h);
    const outUrl = canvas.toDataURL('image/jpeg', 0.85);
    const estSize = Math.round((outUrl.length * 3) / 4);
    return { dataUrl: outUrl, size: estSize, mime: 'image/jpeg' };
  } catch {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, size: file.size, mime };
  }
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
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onAttachmentError,
  status,
  placeholder = 'Pregunta lo que necesites…',
  keyboardOpen = false,
  onRun,
  onStop,
  onGazeChange,
  error,
}: CommandBarProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const pulseRef = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const isRunning = status === 'running' || status === 'stopping';
  const canSend = !isRunning && (value.trim().length > 0 || attachments.length > 0);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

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

  const ingestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (!files.length) return;
      onAttachmentError?.(null);

      const remaining = MAX_ATTACHMENTS - attachments.length;
      if (remaining <= 0) {
        onAttachmentError?.(`Máximo ${MAX_ATTACHMENTS} archivos por mensaje.`);
        return;
      }

      const slice = files.slice(0, remaining);
      const next: ChatAttachment[] = [];

      for (const file of slice) {
        if (file.size > MAX_FILE_BYTES) {
          onAttachmentError?.(`«${file.name}» supera el límite de 18 MB.`);
          continue;
        }
        const rawMime = inferMimeType(file);
        const kind = classifyKind(rawMime, file.name);
        try {
          if (kind === 'image') {
            const { dataUrl, size, mime } = await compressLargeImageIfNeeded(file, rawMime);
            next.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file.name || 'imagen.jpg',
              mime_type: mime,
              data_url: dataUrl,
              size,
              kind,
              preview: dataUrl,
            });
          } else {
            const dataUrl = await readFileAsDataUrl(file);
            next.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file.name || 'archivo',
              mime_type: rawMime,
              data_url: dataUrl,
              size: file.size,
              kind,
            });
          }
        } catch {
          onAttachmentError?.(`No se pudo leer «${file.name}».`);
        }
      }

      if (next.length > 0) {
        onAddAttachments(next);
      }
      if (files.length > remaining) {
        onAttachmentError?.(`Solo se añadieron los primeros ${remaining} archivos (máximo ${MAX_ATTACHMENTS}).`);
      }
    },
    [attachments.length, onAddAttachments, onAttachmentError]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      void ingestFiles(e.target.files);
    }
    e.target.value = '';
    setMenuOpen(false);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      void ingestFiles(items);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) {
      void ingestFiles(e.dataTransfer.files);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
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
        paddingBottom: keyboardOpen ? '8px' : '4px',
      }}
      className="relative z-20 shrink-0 px-4 sm:px-6 pt-1"
    >
      {/* Hidden native pickers */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="mx-auto w-full max-w-[760px] relative">
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-2.5 px-4 py-2 rounded-[16px] liquid-glass-subtle border-[#D70015]/25 text-[12.5px] text-[#D70015] dark:text-[#FF453A] text-center"
          >
            {error}
          </motion.div>
        )}

        {/* Liquid-glass attachment picker popover */}
        <div ref={menuRef} className="relative">
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.86 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.88 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                style={{ transformOrigin: 'bottom left' }}
                className="absolute left-0 bottom-full mb-3 z-30 min-w-[208px] rounded-[24px] bg-[#242428]/88 backdrop-blur-2xl border border-white/[0.14] py-1.5 shadow-[0_22px_56px_rgba(0,0,0,0.72),inset_0_0.5px_0_rgba(255,255,255,0.2)] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="w-full flex items-center gap-3.5 px-4 py-3 text-[15px] font-normal text-white hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors text-left"
                >
                  <ImageIcon className="w-[19px] h-[19px] text-white stroke-[1.7] shrink-0" />
                  <span>Foto o vídeo</span>
                </button>
                <div className="mx-4 border-t border-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="w-full flex items-center gap-3.5 px-4 py-3 text-[15px] font-normal text-white hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors text-left"
                >
                  <AudioLines className="w-[19px] h-[19px] text-white stroke-[1.7] shrink-0" />
                  <span>Audio</span>
                </button>
                <div className="mx-4 border-t border-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center gap-3.5 px-4 py-3 text-[15px] font-normal text-white hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors text-left"
                >
                  <FileText className="w-[19px] h-[19px] text-white stroke-[1.7] shrink-0" />
                  <span>Archivo</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragging) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`liquid-glass rounded-[28px] pl-1.5 pr-1.5 py-1.5 transition-all focus-within:ring-1 focus-within:ring-white/20 ${
              dragging ? 'ring-2 ring-[#2C7DF7]/70' : ''
            }`}
          >
            {/* Attachment Preview Strip */}
            <AnimatePresence initial={false}>
              {attachments.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap gap-2 px-2 pb-2.5 pt-0.5">
                    {attachments.map((att) => (
                      <motion.div
                        key={att.id}
                        initial={{ opacity: 0, scale: 0.88 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        className="relative group"
                      >
                        {att.kind === 'image' && att.preview ? (
                          <div className="w-14 h-14 rounded-[14px] overflow-hidden border border-white/12 bg-black">
                            <img
                              src={att.preview}
                              alt={att.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="h-12 max-w-[190px] px-3 rounded-[14px] bg-white/[0.08] border border-white/10 flex items-center gap-2">
                            {att.kind === 'video' ? (
                              <Film className="w-4 h-4 text-white/80 shrink-0" />
                            ) : att.kind === 'audio' ? (
                              <AudioLines className="w-4 h-4 text-white/80 shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 text-white/80 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-[12px] font-medium text-white truncate">
                                {att.name}
                              </p>
                              <p className="text-[10.5px] text-white/50">
                                {formatBytes(att.size)}
                              </p>
                            </div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveAttachment(att.id)}
                          aria-label={`Quitar ${att.name}`}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#2C2C2E] border border-white/20 text-white flex items-center justify-center active:scale-90 transition-transform"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </motion.div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-end gap-1.5">
              <JellyButton
                onClick={() => setMenuOpen((prev) => !prev)}
                disabled={isRunning}
                ariaLabel="Adjuntar"
                intensity="subtle"
                maxPull={8}
                pressScale={1.08}
                className="apple-focus shrink-0 w-9 h-9 rounded-full hover:bg-white/[0.08] text-white/75 flex items-center justify-center transition-colors disabled:opacity-40"
              >
                <Plus
                  className={`w-[21px] h-[21px] stroke-[1.9] transition-transform duration-200 ${
                    menuOpen ? 'rotate-45' : ''
                  }`}
                />
              </JellyButton>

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
                onPaste={handlePaste}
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
                className="flex-1 resize-none bg-transparent py-1.5 text-[16px] leading-[1.4] text-white placeholder:text-[#8E8E93] focus:outline-none apple-scroll"
              />

              {isRunning ? (
                <JellyButton
                  onClick={onStop}
                  disabled={status === 'stopping'}
                  ariaLabel="Detener"
                  intensity="bouncy"
                  maxPull={12}
                  pressScale={1.12}
                  className="apple-focus shrink-0 w-9 h-9 rounded-full bg-[#FF453A] text-white flex items-center justify-center disabled:opacity-60"
                >
                  <Square className="w-3 h-3 fill-current" />
                </JellyButton>
              ) : (
                <JellyButton
                  preventMouseDownFocus
                  onClick={() => {
                    onGazeChange?.(null);
                    onRun();
                    if (window.navigator.maxTouchPoints > 0) {
                      textareaRef.current?.blur();
                    }
                  }}
                  disabled={!canSend}
                  ariaLabel="Enviar"
                  intensity="bouncy"
                  maxPull={12}
                  pressScale={1.12}
                  className="apple-focus shrink-0 w-9 h-9 rounded-full bg-[#2C7DF7] text-white flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <ArrowUp className="w-[18px] h-[18px] stroke-[2.3]" />
                </JellyButton>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
