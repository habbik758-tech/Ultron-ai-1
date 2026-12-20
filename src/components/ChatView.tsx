import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Mic,
  MicOff,
  Send,
  Terminal,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { ChatMessage, PendingAction, UltronSettings } from '../types';
import { SLASH_COMMANDS } from '../utils/instantCommands';
import { formatTimeAgo, getHostLabel, isSafeExternalUrl } from '../utils/ultronLogic';
import { ActionApprovalCard } from './ActionApprovalCard';

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[12px] text-zinc-100">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-zinc-200">
          {part.slice(1, -1)}
        </em>
      );
    }
    return part;
  });
}

interface ChatViewProps {
  messages: ChatMessage[];
  settings: UltronSettings;
  accentColor: string;
  isSending: boolean;
  isListening: boolean;
  interimText: string;
  onSendMessage: (text: string) => void;
  onRunSlashCommand: (cmd: string) => void;
  onToggleListening: () => void;
  onOpenVision: () => void;
  onSpeakText: (text: string) => void;
  onApproveAction: (action: PendingAction) => void;
  onRejectAction: (actionId: string) => void;
  onClearChat: () => void;
}

export function ChatView({
  messages,
  settings,
  accentColor,
  isSending,
  isListening,
  interimText,
  onSendMessage,
  onRunSlashCommand,
  onToggleListening,
  onOpenVision,
  onSpeakText,
  onApproveAction,
  onRejectAction,
  onClearChat,
}: ChatViewProps) {
  const [draft, setDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const showPalette = draft.startsWith('/');
  const filteredCommands = useMemo(() => {
    if (!showPalette) return [];
    const q = draft.toLowerCase().trim();
    if (q === '/') return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (c) => c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)
    );
  }, [draft, showPalette]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || isSending) return;
    setDraft('');
    if (clean.startsWith('/')) {
      onRunSlashCommand(clean);
      return;
    }
    onSendMessage(clean);
  };

  const handlePickCommand = (cmd: string) => {
    setDraft('');
    onRunSlashCommand(cmd);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-4 pt-4 sm:px-6">
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-white/[0.08]">
        <div>
          <h1 className="text-lg font-display font-semibold text-white">Conversation</h1>
          <p className="text-xs text-zinc-400">
            {messages.length} messages · {settings.language} · Type <span className="font-mono text-zinc-300">/</span> for commands
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            aria-label="Clear chat history"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Scrollable Feed */}
      <div className="ultron-scroll flex-1 space-y-4 overflow-y-auto py-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-base font-display font-semibold text-white">
              Start talking to OpenUltron
            </p>
            <p className="mt-1.5 max-w-sm text-sm text-zinc-400">
              Ask questions in English, Hinglish, or Hindi, or type <span className="font-mono text-zinc-200">/</span> for instant slash commands. Side-effect actions always ask for approval first.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {[
                'Remind me to pay electricity bill Friday',
                'Remember that my workspace theme is dark',
                '5 minute ka timer lagao',
                '/humanoid',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() =>
                    prompt.startsWith('/') ? onRunSlashCommand(prompt) : onSendMessage(prompt)
                  }
                  className="min-h-[44px] rounded-xl border border-white/10 bg-[#14141B] px-4 py-2 text-xs text-zinc-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 sm:max-w-[78%] ${
                  msg.role === 'user'
                    ? 'text-white'
                    : msg.error
                    ? 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                    : 'border border-white/[0.08] bg-[#14141B] text-zinc-100'
                }`}
                style={msg.role === 'user' ? { backgroundColor: accentColor } : undefined}
              >
                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                  {msg.role === 'assistant' && !msg.error ? renderInlineMarkdown(msg.text) : msg.text}
                </p>

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-white/10 pt-2.5">
                    {msg.sources
                      .filter((s) => isSafeExternalUrl(s.url))
                      .map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-zinc-200 hover:text-white underline-offset-2 hover:underline"
                        >
                          <span>{src.title ? src.title.slice(0, 32) : getHostLabel(src.url)}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ))}
                  </div>
                )}
              </div>

              {msg.pendingActions && msg.pendingActions.length > 0 && (
                <div className="mt-2.5 w-full max-w-[88%] space-y-2 sm:max-w-[78%]">
                  {msg.pendingActions.map((act) => (
                    <ActionApprovalCard
                      key={act.id}
                      action={act}
                      onApprove={onApproveAction}
                      onReject={onRejectAction}
                    />
                  ))}
                </div>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[11px] text-zinc-500">
                <span className="font-mono">{formatTimeAgo(msg.timestamp)}</span>
                {msg.role === 'assistant' && !msg.error && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-zinc-400">
                      {msg.instant
                        ? 'Instant · 0ms'
                        : typeof msg.latencyMs === 'number'
                        ? `${msg.latencyMs}ms`
                        : 'AI'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      aria-label="Copy reply"
                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onSpeakText(msg.text)}
                      aria-label="Read reply aloud"
                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <Volume2 className="h-3 w-3" />
                      <span>Speak</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}

        {isSending && (
          <div className="flex items-start">
            <div className="rounded-2xl border border-white/[0.08] bg-[#14141B] px-4 py-3 text-sm text-zinc-400">
              Thinking…
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Bottom Composer + Slash Command Palette */}
      <div className="relative mt-auto border-t border-white/[0.08] bg-[#0A0A0D] py-3">
        {showPalette && filteredCommands.length > 0 && (
          <div
            role="listbox"
            aria-label="Command palette"
            className="ultron-scroll absolute bottom-full left-0 right-0 z-20 mb-2 max-h-64 overflow-y-auto rounded-2xl border border-white/12 bg-[#12121A] p-1.5 shadow-2xl"
          >
            {filteredCommands.map((item) => (
              <button
                key={item.cmd}
                type="button"
                role="option"
                aria-selected="false"
                onClick={() => handlePickCommand(item.cmd)}
                className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-xs hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 font-mono font-medium text-white">
                  <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                  {item.cmd}
                </span>
                <span className="text-zinc-400 truncate">{item.desc}</span>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {isListening && (
            <p className="mb-2 text-xs text-zinc-300">
              Listening{interimText ? `: “${interimText}”` : '…'}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenVision}
              aria-label="Open Vision camera"
              className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white transition-colors cursor-pointer"
            >
              <Camera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleListening}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              className={`flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                isListening
                  ? 'text-white'
                  : 'border border-white/12 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
              }`}
              style={isListening ? { backgroundColor: accentColor } : undefined}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <label htmlFor="chat-composer-input" className="sr-only">
              Message OpenUltron
            </label>
            <input
              id="chat-composer-input"
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask Ultron or /…"
              className="min-h-[48px] flex-1 rounded-xl border border-white/12 bg-[#121218] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-white/35 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isSending}
              aria-label="Send message"
              className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
