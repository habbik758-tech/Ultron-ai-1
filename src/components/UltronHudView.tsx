import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  AudioLines,
  Crosshair,
  Eye,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Sparkles,
  Square,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import {
  ACCENTS,
  type ActiveTimer,
  type ChatMessage,
  type LogEntry,
  type MorningBriefData,
  type PendingAction,
  type Reminder,
  type SourcesSubTab,
  type TabId,
  type UltronSettings,
} from '../types';
import type { OrbState } from '../lib/orbStates';
import { formatCountdown, formatTimeAgo } from '../utils/ultronLogic';
import { UltronCoreStage } from './UltronCoreStage';
import { ActionApprovalCard } from './ActionApprovalCard';

interface UltronHudViewProps {
  orbState: OrbState;
  audioLevel: number;
  interimText: string;
  voiceError: string | null;
  demoActive: boolean;
  demoStateLabel: OrbState;
  lastAssistantMessage: ChatMessage | null;
  pendingActions: PendingAction[];
  reminders: Reminder[];
  memoryCount: number;
  trustedMemoryCount: number;
  voiceChatActive: boolean;
  recentLogs: LogEntry[];
  brief: MorningBriefData | null;
  settings: UltronSettings;
  activeTimer: ActiveTimer | null;
  isSending: boolean;
  onCorePress: () => void;
  onToggleVoiceChat: () => void;
  onSendMessage: (text: string) => void;
  onApproveAction: (action: PendingAction) => void;
  onRejectAction: (actionId: string) => void;
  onSpeakText: (text: string) => void;
  onToggleLook: () => void;
  onToggleDemo: () => void;
  onDemoLabel: (state: OrbState) => void;
  onToggleTimer: () => void;
  onClearTimer: () => void;
  onNavigate: (tab: TabId, subTab?: SourcesSubTab) => void;
}

const STATE_LABEL: Record<OrbState, string> = {
  idle: 'Ready · Tap core to speak',
  wake: 'Wake word detected',
  listen: 'Listening',
  easy: 'Thinking · Fast',
  normal: 'Thinking · Balanced',
  hard: 'Thinking · Deep',
  tool: 'Preparing tool action',
  speak: 'Speaking',
  success: 'Completed',
  error: 'Needs attention',
};

export function UltronHudView({
  orbState,
  audioLevel,
  interimText,
  voiceError,
  demoActive,
  demoStateLabel,
  lastAssistantMessage,
  pendingActions,
  reminders,
  memoryCount,
  trustedMemoryCount,
  voiceChatActive,
  recentLogs,
  brief,
  settings,
  activeTimer,
  isSending,
  onCorePress,
  onToggleVoiceChat,
  onSendMessage,
  onApproveAction,
  onRejectAction,
  onSpeakText,
  onToggleLook,
  onToggleDemo,
  onDemoLabel,
  onToggleTimer,
  onClearTimer,
  onNavigate,
}: UltronHudViewProps) {
  const [draft, setDraft] = useState('');
  const accentColor = ACCENTS[settings.accent]?.c ?? '#ff2a1f';
  const activeReminders = reminders.filter((r) => !r.done);
  const effectiveState = demoActive ? demoStateLabel : orbState;

  const avgLatency = (() => {
    const vals = recentLogs.filter((l) => typeof l.latencyMs === 'number').map((l) => l.latencyMs as number);
    if (vals.length === 0) return null;
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  })();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || isSending) return;
    setDraft('');
    onSendMessage(clean);
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-4 sm:px-6 lg:py-7">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left HUD Panel (Desktop) — Recent Actions / Logs */}
        <aside className="hidden lg:block lg:col-span-3 space-y-4">
          <div className="rounded-3xl border border-white/[0.08] bg-[#101016] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold text-zinc-200">Recent activity</h2>
              <button
                type="button"
                onClick={() => onNavigate('logs')}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Logs
              </button>
            </div>
            {recentLogs.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500">No commands run yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {recentLogs.slice(-5).reverse().map((entry) => (
                  <li key={entry.id} className="border-b border-white/[0.05] pb-2 last:border-0 last:pb-0">
                    <p className="text-xs text-zinc-200 line-clamp-2">{entry.message}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
                      {formatTimeAgo(entry.timestamp)} · {entry.category}
                      {entry.latencyMs ? ` · ${entry.latencyMs}ms` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#101016] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold text-zinc-200">Active reminders</h2>
              <button
                type="button"
                onClick={() => onNavigate('sources', 'reminders')}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                All ({activeReminders.length})
              </button>
            </div>
            {activeReminders.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500">All clear.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {activeReminders.slice(0, 3).map((r) => (
                  <li key={r.id}>
                    <p className="text-xs text-zinc-200 truncate">{r.title}</p>
                    <p className="text-[11px] text-zinc-500">{r.dueLabel}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Center Core Stage (Orb / Sentinel Hologram + SVG Rings) */}
        <section className="flex flex-col items-center lg:col-span-6">
          {activeTimer && (
            <div className="mb-4 flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-white/12 bg-[#14141B] px-4 py-2.5">
              <div>
                <p className="text-xs text-zinc-400">{activeTimer.label}</p>
                <p className="font-mono text-lg font-medium text-white tabular-nums">
                  {formatCountdown(activeTimer.remainingSeconds)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onToggleTimer}
                  aria-label={activeTimer.running ? 'Pause timer' : 'Resume timer'}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12] cursor-pointer"
                >
                  {activeTimer.running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={onClearTimer}
                  aria-label="Clear timer"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div className="relative flex w-full flex-col items-center rounded-3xl border border-white/[0.08] bg-[#0E0E14] px-4 py-6 sm:px-6 sm:py-8">
            <div className="text-center">
              <h1 className="text-xl font-display font-semibold tracking-tight text-white sm:text-2xl">
                {settings.userName && settings.userName !== 'Friend'
                  ? `Ready, ${settings.userName}`
                  : settings.look === 'humanoid'
                  ? 'Sentinel ready'
                  : 'Ready when you are'}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {settings.language} · {settings.mode} · {ACCENTS[settings.accent].label}
              </p>
            </div>

            <div className="my-4 sm:my-5 flex items-center justify-center">
              <UltronCoreStage
                look={settings.look}
                orbStyle={settings.orbStyle}
                state={effectiveState}
                audioLevel={audioLevel}
                accentColor={accentColor}
                demoActive={demoActive}
                size={236}
                onPress={onCorePress}
                onDemoStateLabel={onDemoLabel}
              />
            </div>

            <p className="text-sm font-medium text-zinc-100" role="status">
              {demoActive
                ? `Demo · ${STATE_LABEL[demoStateLabel]}`
                : voiceChatActive
                ? orbState === 'listen'
                  ? 'Voice chat · Listening (speak anytime)'
                  : orbState === 'speak'
                  ? 'Voice chat · Ultron speaking (tap orb to interrupt)'
                  : orbState === 'easy' || orbState === 'normal' || orbState === 'hard'
                  ? 'Voice chat · Thinking…'
                  : 'Voice chat live · Ready'
                : STATE_LABEL[orbState]}
            </p>

            {interimText && (
              <p className="mt-2 max-w-md text-center text-sm text-zinc-200/90" aria-live="polite">
                “{interimText}”
              </p>
            )}

            {voiceError && (
              <p className="mt-3 max-w-md rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-center text-xs text-rose-200">
                {voiceError}
              </p>
            )}

            {/* Exact OpenUltron Mode Controls Row */}
            <div className="mt-5 grid w-full max-w-md grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-center">
              <button
                type="button"
                onClick={onToggleVoiceChat}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: voiceChatActive ? '#dc2626' : accentColor }}
              >
                <AudioLines className={`h-4 w-4 ${voiceChatActive ? 'animate-pulse' : ''}`} />
                <span>{voiceChatActive ? 'End voice chat' : 'Voice chat'}</span>
              </button>

              <button
                type="button"
                onClick={onCorePress}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.11] transition-colors cursor-pointer whitespace-nowrap"
              >
                {orbState === 'listen' ? (
                  <>
                    <MicOff className="h-4 w-4" />
                    <span>Stop mic</span>
                  </>
                ) : orbState === 'speak' ? (
                  <>
                    <Square className="h-4 w-4" />
                    <span>Interrupt</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    <span>Tap to speak</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleLook}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserRound className="h-4 w-4" />
                <span>{settings.look === 'orb' ? 'Humanoid' : 'Neural orb'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('vision')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-4 w-4" />
                <span>Vision mode</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('pilot')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap col-span-2 sm:col-span-1"
              >
                <Crosshair className="h-4 w-4" />
                <span>Pilot mode</span>
              </button>
            </div>

            {/* Latest reply preview */}
            {lastAssistantMessage && (
              <div className="mt-6 w-full border-t border-white/[0.08] pt-4">
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={`text-sm leading-relaxed whitespace-pre-wrap ${
                      lastAssistantMessage.error ? 'text-rose-300' : 'text-zinc-200'
                    }`}
                  >
                    {lastAssistantMessage.text}
                  </p>
                  {!lastAssistantMessage.error && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(lastAssistantMessage.text)}
                      aria-label="Read reply aloud"
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
                  <span>
                    {lastAssistantMessage.instant
                      ? 'Instant local command · 0ms'
                      : lastAssistantMessage.latencyMs
                      ? `${lastAssistantMessage.latencyMs}ms`
                      : 'Reply'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('chat')}
                    className="inline-flex items-center gap-1 font-medium text-zinc-200 hover:text-white cursor-pointer"
                  >
                    <span>Open chat</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Approval Cards */}
            {pendingActions.length > 0 && (
              <div className="mt-4 w-full space-y-2.5">
                {pendingActions.map((act) => (
                  <ActionApprovalCard
                    key={act.id}
                    action={act}
                    onApprove={onApproveAction}
                    onReject={onRejectAction}
                  />
                ))}
              </div>
            )}

            {/* Command Bar */}
            <form onSubmit={handleSubmit} className="mt-5 flex w-full items-center gap-2">
              <label htmlFor="hud-command-input" className="sr-only">
                Type a command for Ultron
              </label>
              <input
                id="hud-command-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask Ultron or try “humanoid mode”…"
                className="min-h-[48px] flex-1 rounded-xl border border-white/12 bg-[#09090D] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || isSending}
                aria-label="Send command"
                className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40 cursor-pointer transition-opacity"
                style={{ backgroundColor: accentColor }}
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </section>

        {/* Right HUD Panel — System Telemetry & Instant Commands */}
        <aside className="space-y-4 lg:col-span-3">
          <div className="rounded-3xl border border-white/[0.08] bg-[#101016] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold text-zinc-200">System</h2>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Dashboard
              </button>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-zinc-500">Orb engine</dt>
                <dd className="mt-0.5 font-mono text-zinc-100 capitalize">{settings.orbStyle}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Avg latency</dt>
                <dd className="mt-0.5 font-mono text-zinc-100">{avgLatency !== null ? `${avgLatency}ms` : '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Reminders</dt>
                <dd className="mt-0.5 font-mono text-zinc-100">{activeReminders.length} active</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Memory facts</dt>
                <dd className="mt-0.5 font-mono text-zinc-100">
                  <button
                    type="button"
                    onClick={() => onNavigate('sources', 'memory')}
                    className="hover:underline cursor-pointer"
                  >
                    {trustedMemoryCount}/{memoryCount} trusted
                  </button>
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Look</dt>
                <dd className="mt-0.5 font-mono text-zinc-100 capitalize">{settings.look}</dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={onToggleDemo}
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] text-xs font-medium text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{demoActive ? 'Stop 10-state tour' : 'Preview 10 orb states'}</span>
            </button>
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#101016] p-4">
            <h2 className="text-xs font-display font-semibold text-zinc-200">Instant commands</h2>
            <div className="mt-2.5 space-y-1.5">
              {[
                'humanoid mode',
                '5 minute ka timer lagao',
                'time kya hua',
                '12 + 30',
              ].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => onSendMessage(cmd)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 text-left text-xs text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                >
                  <span className="truncate">{cmd}</span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-zinc-500" />
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#101016] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold text-zinc-200">Morning brief</h2>
              <button
                type="button"
                onClick={() => onNavigate('sources', 'brief')}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                {brief ? 'Open' : 'Generate'}
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400 line-clamp-3">
              {brief ? brief.brief : `Daily focus & brief for ${settings.city}.`}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
