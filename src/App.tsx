import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Camera,
  Compass,
  Crosshair,
  Database,
  GitBranch,
  Menu,
  MessageSquare,
  Radio,
  ScrollText,
  Settings as SettingsIcon,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ACCENTS,
  type ActiveTimer,
  type AgentItem,
  type ChatMessage,
  type LogEntry,
  type MemoryCategory,
  type MemoryItem,
  type MemorySource,
  type MemoryTrust,
  type MorningBriefData,
  type PendingAction,
  type PilotSession,
  type PilotStep,
  type PriorityLevel,
  type Reminder,
  type SourceCitation,
  type SourcesSubTab,
  type TabId,
  type UltronSettings,
  type UploadedDoc,
  type VoiceIdProfile,
} from './types';
import {
  clearAllLocalData,
  DEFAULT_AGENTS,
  DEFAULT_MEMORIES,
  DEFAULT_REMINDERS,
  DEFAULT_SETTINGS,
  loadAgents,
  loadBrief,
  loadDocs,
  loadLogs,
  loadMemories,
  loadMessages,
  loadReminders,
  loadSettings,
  loadVoiceId,
  loadWorkflowRuns,
  loadWorkflows,
  saveAgents,
  saveBrief,
  saveDocs,
  saveLogs,
  saveMemories,
  saveMessages,
  saveReminders,
  saveSettings,
  saveVoiceId,
  saveWorkflowRuns,
  saveWorkflows,
} from './utils/storage';
import {
  createReminderRecord,
  sanitizeActionTitle,
} from './utils/ultronLogic';
import { matchInstantCommand } from './utils/instantCommands';
import {
  resolveOrbState,
  type Effort,
  type HudPhase,
  type OrbState,
} from './lib/orbStates';
import { useVoiceAssistant } from './hooks/useVoiceAssistant';
import { UltronHudView } from './components/UltronHudView';
import { ChatView } from './components/ChatView';
import { VisionView } from './components/VisionView';
import { PilotView } from './components/PilotView';
import { AgentsView } from './components/AgentsView';
import { DashboardView } from './components/DashboardView';
import { DataSourcesView } from './components/DataSourcesView';
import { LogsView } from './components/LogsView';
import { SettingsView } from './components/SettingsView';
import { isBargeIn, isPastEcho } from './lib/echo';
import { SystemPulse } from './components/SystemPulse';
import { UltronTour } from './components/UltronTour';
import { GetStartedView } from './components/GetStartedView';
import { WorkflowsView } from './components/WorkflowsView';
import {
  DEFAULT_WORKFLOWS,
  type WorkflowDefinition,
  type WorkflowRunResult,
} from './lib/workflowEngine';
import {
  createFactRecord,
  parseFactsJsonl,
  promoteReviewedFacts,
  retrieveRelevantFacts,
  setFactTrust,
  upsertFact,
} from './lib/factStore';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const ALL_NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Radio }> = [
  { id: 'ultron', label: 'Ultron', icon: Radio },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'vision', label: 'Vision', icon: Camera },
  { id: 'pilot', label: 'Pilot', icon: Crosshair },
  { id: 'workflows', label: 'Workflows', icon: GitBranch },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'dashboard', label: 'Dashboard', icon: Activity },
  { id: 'sources', label: 'Sources', icon: Database },
  { id: 'logs', label: 'Logs', icon: ScrollText },
  { id: 'started', label: 'Get started', icon: Compass },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const MOBILE_PRIMARY_TABS: Array<{ id: TabId; label: string; icon: typeof Radio }> = [
  { id: 'ultron', label: 'Ultron', icon: Radio },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'vision', label: 'Vision', icon: Camera },
  { id: 'agents', label: 'Agents', icon: Bot },
];

const MORE_DRAWER_TABS: Array<{ id: TabId; label: string; desc: string; icon: typeof Radio }> = [
  { id: 'pilot', label: 'Pilot mode', desc: 'Multi-step goal planner with approvals', icon: Crosshair },
  { id: 'workflows', label: 'Workflows', desc: 'Parallel DAG pipelines & TOML import', icon: GitBranch },
  { id: 'dashboard', label: 'Dashboard', desc: 'Latency, reminders, and local telemetry', icon: Activity },
  { id: 'sources', label: 'Data sources', desc: 'Reminders, Memory, Brief, Docs & Connectors', icon: Database },
  { id: 'logs', label: 'Logs', desc: 'Live trace events and JSON export', icon: ScrollText },
  { id: 'started', label: 'Get started', desc: 'Repo module inventory & guided tour', icon: Compass },
  { id: 'settings', label: 'Settings', desc: '7 accents, Ultron voice FX, Voice ID & mic', icon: SettingsIcon },
];

function mapThinkingToEffort(level: UltronSettings['thinkingLevel']): Effort {
  if (level === 'high') return 'hard';
  if (level === 'medium') return 'normal';
  return 'easy';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('ultron');
  const [sourcesSubTab, setSourcesSubTab] = useState<SourcesSubTab>('reminders');
  const [moreOpen, setMoreOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const lastSpokenRef = useRef<string[]>([]);

  const [settings, setSettings] = useState<UltronSettings>(() => loadSettings());
  const [reminders, setReminders] = useState<Reminder[]>(() => loadReminders());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [brief, setBrief] = useState<MorningBriefData | null>(() => loadBrief());
  const [agents, setAgents] = useState<AgentItem[]>(() => loadAgents());
  const [logs, setLogs] = useState<LogEntry[]>(() => loadLogs());
  const [docs, setDocs] = useState<UploadedDoc[]>(() => loadDocs());
  const [voiceId, setVoiceId] = useState<VoiceIdProfile | null>(() => loadVoiceId());
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>(() => loadWorkflows());
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunResult[]>(() => loadWorkflowRuns());
  const [workflowRunning, setWorkflowRunning] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);
  const [pilotSession, setPilotSession] = useState<PilotSession | null>(null);
  const [pilotLoading, setPilotLoading] = useState(false);
  const [pilotError, setPilotError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const [voiceChatActive, setVoiceChatActive] = useState(false);

  // 10-state Orb engine timestamps & demo tour
  const [demoActive, setDemoActive] = useState(() =>
    typeof window !== 'undefined' ? window.location.search.includes('orbdemo') : false
  );
  const [demoStateLabel, setDemoStateLabel] = useState<OrbState>('idle');
  const [orbNow, setOrbNow] = useState(() => performance.now());
  const [activeToolsCount, setActiveToolsCount] = useState(0);
  const wakeAtRef = useRef(-Infinity);
  const doneAtRef = useRef(-Infinity);
  const errorAtRef = useRef(-Infinity);
  const lastEscRef = useRef(0);
  const voiceChatRef = useRef(false);
  const relistenTimerRef = useRef<number | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const messagesRef = useRef(messages);
  const remindersRef = useRef(reminders);
  const memoriesRef = useRef(memories);
  const docsRef = useRef(docs);
  const settingsRef = useRef(settings);

  messagesRef.current = messages;
  remindersRef.current = reminders;
  memoriesRef.current = memories;
  docsRef.current = docs;
  settingsRef.current = settings;
  voiceChatRef.current = voiceChatActive;

  const accentColor = ACCENTS[settings.accent]?.c ?? '#ff2a1f';

  // Sync dynamic CSS accent variable
  useEffect(() => {
    document.documentElement.style.setProperty('--acc', accentColor);
  }, [accentColor]);

  // Persist local state
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveReminders(reminders), [reminders]);
  useEffect(() => saveMemories(memories), [memories]);
  useEffect(() => saveMessages(messages), [messages]);
  useEffect(() => saveBrief(brief), [brief]);
  useEffect(() => saveAgents(agents), [agents]);
  useEffect(() => saveLogs(logs), [logs]);
  useEffect(() => saveDocs(docs), [docs]);
  useEffect(() => saveVoiceId(voiceId), [voiceId]);
  useEffect(() => saveWorkflows(workflows), [workflows]);
  useEffect(() => saveWorkflowRuns(workflowRuns), [workflowRuns]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const appendLog = useCallback(
    (
      level: LogEntry['level'],
      category: LogEntry['category'],
      message: string,
      latencyMs?: number
    ) => {
      const entry: LogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        level,
        category,
        message,
        latencyMs,
      };
      setLogs((prev) => [...prev.slice(-149), entry]);
    },
    []
  );

  const pulseOrbBeat = useCallback((kind: 'wake' | 'done' | 'error') => {
    const now = performance.now();
    if (kind === 'wake') wakeAtRef.current = now;
    else if (kind === 'done') doneAtRef.current = now;
    else errorAtRef.current = now;
    setOrbNow(now);
    window.setTimeout(() => setOrbNow(performance.now()), kind === 'wake' ? 760 : kind === 'done' ? 1860 : 2660);
  }, []);

  // Countdown timer loop
  useEffect(() => {
    if (!activeTimer?.running) return;
    const id = window.setInterval(() => {
      setActiveTimer((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.remainingSeconds <= 1) {
          showToast(`${prev.label} finished`);
          appendLog('info', 'tool', `${prev.label} completed.`);
          return { ...prev, remainingSeconds: 0, running: false };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTimer?.running, appendLog, showToast]);

  // Double-tap Escape to halt active Pilot session (parity with OpenUltron safety stop)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const now = Date.now();
      if (now - lastEscRef.current < 650) {
        setPilotSession((prev) => {
          if (!prev?.active) return prev;
          showToast('Pilot halted (Esc × 2)');
          appendLog('warn', 'pilot', 'Pilot halted via double Escape.');
          return {
            ...prev,
            active: false,
            steps: prev.steps.map((s) => (s.status === 'pending' ? { ...s, status: 'stopped' } : s)),
          };
        });
      }
      lastEscRef.current = now;
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendLog, showToast]);

  const sendMessageRef = useRef<(text: string, opts?: { fromVoice?: boolean }) => Promise<void>>(async () => {});
  const voiceRef = useRef<ReturnType<typeof useVoiceAssistant> | null>(null);

  const scheduleRelisten = useCallback((delayMs = 680) => {
    if (relistenTimerRef.current !== null) {
      window.clearTimeout(relistenTimerRef.current);
      relistenTimerRef.current = null;
    }
    if (!voiceChatRef.current) return;
    relistenTimerRef.current = window.setTimeout(() => {
      relistenTimerRef.current = null;
      if (!voiceChatRef.current) return;
      voiceRef.current?.startListening(false, true);
    }, delayMs);
  }, []);

  const voice = useVoiceAssistant({
    language: settings.language,
    wakeWord: settings.wakeWord,
    voiceEngine: settings.voiceEngine,
    ultronVoice: settings.ultronVoice,
    ultronFx: settings.ultronFx,
    rate: settings.rate,
    onFinalTranscript: (transcript) => {
      // Exact OpenUltron echo & barge-in check (ported from lib/echo.ts)
      const recent = lastSpokenRef.current;
      if (recent.length > 0 && isPastEcho(transcript, recent)) {
        if (voiceChatRef.current) scheduleRelisten(680);
        return;
      }
      if (settingsRef.current.bargeIn && recent.length > 0 && isBargeIn(transcript, recent[recent.length - 1])) {
        voice.stopSpeaking();
      }
      // Allow natural Hindi/Hinglish/English exit words in live voice-to-voice mode
      if (
        voiceChatRef.current &&
        /^(stop|stop voice|bye|goodbye|ruk jao|band karo|chup|quiet|exit voice)$/i.test(transcript.trim())
      ) {
        setVoiceChatActive(false);
        voiceChatRef.current = false;
        if (relistenTimerRef.current !== null) {
          window.clearTimeout(relistenTimerRef.current);
          relistenTimerRef.current = null;
        }
        voice.stopSpeaking();
        voice.stopListening();
        showToast('Voice chat ended');
        appendLog('info', 'voice', 'Voice-to-voice session ended by user.');
        return;
      }
      pulseOrbBeat('wake');
      void sendMessageRef.current(transcript, { fromVoice: true });
    },
    onSpeakEnd: () => {
      if (voiceChatRef.current) {
        scheduleRelisten(680);
      }
    },
  });
  voiceRef.current = voice;

  // Cleanup pending relisten timer on unmount
  useEffect(() => {
    return () => {
      if (relistenTimerRef.current !== null) window.clearTimeout(relistenTimerRef.current);
    };
  }, []);

  // Start/stop hands-free wake word mode when toggled in settings
  useEffect(() => {
    if (voiceChatRef.current) return;
    if (settings.handsFreeWake) {
      voice.startListening(true);
    } else if (voice.isListening) {
      voice.stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.handsFreeWake]);

  const handleStartTimer = useCallback(
    (seconds: number, label: string) => {
      const safeSecs = Math.max(5, Math.min(36000, Math.round(seconds)));
      setActiveTimer({
        label: label || 'Timer',
        totalSeconds: safeSecs,
        remainingSeconds: safeSecs,
        running: true,
      });
      showToast(`Started ${label || 'timer'}`);
      appendLog('info', 'tool', `Started timer: ${label || 'Timer'} (${safeSecs}s)`);
    },
    [appendLog, showToast]
  );

  const handleAddReminder = useCallback(
    (title: string, dueLabel: string, priority: PriorityLevel) => {
      const record = createReminderRecord(title, dueLabel, priority);
      if (!record) return;
      setReminders((prev) => [record, ...prev]);
      showToast('Reminder saved');
      appendLog('info', 'tool', `Reminder added: ${record.title}`);
    },
    [appendLog, showToast]
  );

  const handleAddMemory = useCallback(
    (note: string, category: MemoryCategory, source: MemorySource = 'manual', trust?: MemoryTrust) => {
      const record = createFactRecord(note, {
        category,
        source,
        trust: trust ?? (source === 'auto' ? 'auto' : 'trusted'),
      });
      if (!record) return;
      let outcome = { added: false, upgraded: false };
      setMemories((prev) => {
        const res = upsertFact(prev, record);
        outcome = { added: res.added, upgraded: res.upgraded };
        return res.facts;
      });
      if (source !== 'auto') {
        showToast(outcome.upgraded ? 'Memory promoted to trusted' : 'Saved to LocalFactStore');
      }
      appendLog(
        'info',
        'tool',
        `Fact ${outcome.upgraded ? 'promoted' : outcome.added ? 'stored' : 'deduped'} (${category}, ${record.source}/${record.trust})`
      );
    },
    [appendLog, showToast]
  );

  const handleSetMemoryTrust = useCallback(
    (id: string, trust: MemoryTrust) => {
      setMemories((prev) => setFactTrust(prev, id, trust));
      showToast(`Trust set to ${trust}`);
      appendLog('info', 'tool', `Fact trust updated to ${trust}`);
    },
    [appendLog, showToast]
  );

  const handlePromoteReviewed = useCallback(() => {
    let count = 0;
    setMemories((prev) => {
      const res = promoteReviewedFacts(prev);
      count = res.promotedCount;
      return res.facts;
    });
    showToast(count > 0 ? `Promoted ${count} reviewed fact(s)` : 'No reviewed facts to promote');
  }, [showToast]);

  const handleImportMemories = useCallback(
    (rawContent: string) => {
      const imported = parseFactsJsonl(rawContent);
      if (imported.length === 0) {
        showToast('No valid facts found in file');
        return;
      }
      let addedCount = 0;
      setMemories((prev) => {
        let next = prev;
        for (const item of imported) {
          const res = upsertFact(next, item);
          next = res.facts;
          if (res.added) addedCount++;
        }
        return next;
      });
      showToast(`Imported ${addedCount} new fact(s) from JSONL`);
      appendLog('info', 'system', `Imported ${addedCount} fact(s) into LocalFactStore.`);
    },
    [appendLog, showToast]
  );

  const extractFactsInBackground = useCallback(
    async (userText: string, assistantText: string) => {
      if (!settingsRef.current.autoExtractMemory) return;
      try {
        const res = await fetch('/api/ultron/memory/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userText,
            assistantText,
            existingFacts: memoriesRef.current.slice(0, 30).map((m) => m.text || m.note),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          facts?: Array<{ text: string; category?: MemoryCategory }>;
        };
        const extracted = Array.isArray(data.facts) ? data.facts : [];
        if (extracted.length === 0) return;

        let newCount = 0;
        setMemories((prev) => {
          let next = prev;
          for (const item of extracted) {
            const rec = createFactRecord(item.text, {
              category: item.category ?? 'fact',
              source: 'auto',
              trust: 'auto',
            });
            if (!rec) continue;
            const up = upsertFact(next, rec);
            next = up.facts;
            if (up.added) newCount++;
          }
          return next;
        });
        if (newCount > 0) {
          showToast(`Learned ${newCount} new fact${newCount > 1 ? 's' : ''}`);
          appendLog('info', 'tool', `LocalFactStore auto-extracted ${newCount} fact(s).`);
        }
      } catch {
        // background extraction never interrupts voice/chat flow
      }
    },
    [appendLog, showToast]
  );

  const pushInstantReply = useCallback(
    (userText: string, reply: string) => {
      const now = Date.now();
      setMessages((prev) => [
        ...prev,
        { id: `msg_u_${now}`, role: 'user', text: userText, timestamp: now },
        {
          id: `msg_i_${now + 1}`,
          role: 'assistant',
          text: reply,
          timestamp: now + 1,
          instant: true,
          latencyMs: 0,
        },
      ]);
      appendLog('info', 'instant', `Instant command: ${userText} → ${reply}`, 0);
      pulseOrbBeat('done');
      if ((settingsRef.current.autoSpeak || voiceChatRef.current) && reply !== 'Stopped.') {
        lastSpokenRef.current = [...lastSpokenRef.current.slice(-2), reply];
        voice.speak(reply);
      } else if (voiceChatRef.current) {
        scheduleRelisten(400);
      }
    },
    [appendLog, pulseOrbBeat, scheduleRelisten, voice]
  );

  const sendMessage = useCallback(
    async (rawText: string, opts?: { fromVoice?: boolean }) => {
      const text = rawText.trim();
      if (!text) return;

      // 1) Check 0ms Instant Commands first (parity with OpenUltron)
      const instant = matchInstantCommand(text, new Date(), {
        language: settingsRef.current.language,
        callMe: settingsRef.current.callMe,
        likes: settingsRef.current.ultronLikes,
        dislikes: settingsRef.current.ultronDislikes,
      });
      if (instant.handled) {
        if (instant.type === 'stop') {
          setVoiceChatActive(false);
          voiceChatRef.current = false;
          if (relistenTimerRef.current !== null) {
            window.clearTimeout(relistenTimerRef.current);
            relistenTimerRef.current = null;
          }
          voice.stopSpeaking();
          voice.stopListening();
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'new_chat') {
          setMessages([]);
          showToast('Fresh conversation started');
          appendLog('info', 'instant', 'Started fresh conversation.', 0);
          pulseOrbBeat('done');
          if (voiceChatRef.current) scheduleRelisten(400);
          return;
        }
        if (instant.type === 'learn_voice') {
          setActiveTab('settings');
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'look') {
          setSettings((prev) => ({ ...prev, look: instant.look }));
          setActiveTab('ultron');
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'accent') {
          setSettings((prev) => ({ ...prev, accent: instant.accent }));
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'navigate') {
          setActiveTab(instant.tab);
          if (instant.subTab) setSourcesSubTab(instant.subTab);
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'timer') {
          handleStartTimer(instant.seconds, instant.label);
          pushInstantReply(text, instant.reply);
          return;
        }
        if (instant.type === 'answer') {
          pushInstantReply(text, instant.reply);
          return;
        }
      }

      // 2) Full AI turn via server-side Gemini proxy with LocalFactStore retrieval
      const userMsg: ChatMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        text,
        timestamp: Date.now(),
      };

      const historyPayload = messagesRef.current.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const relevantFacts = retrieveRelevantFacts(memoriesRef.current, text, 14);
      const isVoiceTurn = Boolean(opts?.fromVoice || voiceChatRef.current);

      setMessages((prev) => [...prev, userMsg]);
      setIsSending(true);
      setActiveToolsCount(0);
      voice.setVoiceError(null);
      const started = performance.now();

      try {
        const res = await fetch('/api/ultron/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            voiceChat: isVoiceTurn,
            settings: settingsRef.current,
            memories: relevantFacts.map((m) => ({
              text: m.text || m.note,
              trust: m.trust,
              source: m.source,
              category: m.category,
            })),
            reminders: remindersRef.current
              .filter((r) => !r.done)
              .map((r) => `${r.title} (${r.dueLabel})`),
            docs: docsRef.current.slice(0, 4).map((d) => ({ name: d.name, text: d.text })),
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          pendingActions?: PendingAction[];
          sources?: SourceCitation[];
          latencyMs?: number;
          searchFallbackUsed?: boolean;
          modelUsed?: string;
          error?: string;
        };

        const elapsed =
          typeof data.latencyMs === 'number'
            ? data.latencyMs
            : Math.round(performance.now() - started);

        if (!res.ok) {
          const errText = data.error || 'Could not reach the assistant right now.';
          setMessages((prev) => [
            ...prev,
            {
              id: `msg_e_${Date.now()}`,
              role: 'assistant',
              text: errText,
              timestamp: Date.now(),
              error: true,
              latencyMs: elapsed,
            },
          ]);
          appendLog('error', 'ai', errText, elapsed);
          pulseOrbBeat('error');
          return;
        }

        const safeActions = (data.pendingActions ?? [])
          .map((a) => sanitizeActionTitle(a))
          .filter((a): a is PendingAction => Boolean(a));

        if (safeActions.length > 0) {
          setActiveToolsCount(safeActions.length);
        }

        const replyText = data.reply?.trim() || 'Done.';
        const assistantMsg: ChatMessage = {
          id: `msg_a_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestamp: Date.now(),
          pendingActions: safeActions.length > 0 ? safeActions : undefined,
          sources: data.sources && data.sources.length > 0 ? data.sources : undefined,
          latencyMs: elapsed,
        };

        setMessages((prev) => [...prev, assistantMsg]);
        const modelTag = data.modelUsed ? ` [${data.modelUsed}]` : '';
        appendLog(
          data.searchFallbackUsed ? 'warn' : 'info',
          'ai',
          data.searchFallbackUsed
            ? `AI reply${modelTag} (search paused on key quota) · ${safeActions.length} approval(s)`
            : `AI reply${modelTag} · ${safeActions.length} approval(s)`,
          elapsed
        );
        pulseOrbBeat('done');

        if (settingsRef.current.autoSpeak || voiceChatRef.current || opts?.fromVoice) {
          lastSpokenRef.current = [...lastSpokenRef.current.slice(-2), replyText];
          voice.speak(replyText);
        }

        // OpenUltron-style background fact extraction into LocalFactStore
        void extractFactsInBackground(text, replyText);
      } catch {
        const elapsed = Math.round(performance.now() - started);
        setMessages((prev) => [
          ...prev,
          {
            id: `msg_e_${Date.now()}`,
            role: 'assistant',
            text: 'Network error. Check your connection and try again.',
            timestamp: Date.now(),
            error: true,
            latencyMs: elapsed,
          },
        ]);
        appendLog('error', 'ai', 'Network error during chat request.', elapsed);
        pulseOrbBeat('error');
        if (voiceChatRef.current) {
          scheduleRelisten(1000);
        }
      } finally {
        setIsSending(false);
        setActiveToolsCount(0);
      }
    },
    [appendLog, extractFactsInBackground, handleStartTimer, pulseOrbBeat, pushInstantReply, scheduleRelisten, showToast, voice]
  );

  sendMessageRef.current = sendMessage;

  const handleRunSlashCommand = useCallback(
    (rawCmd: string) => {
      const cmd = rawCmd.trim().toLowerCase();
      if (cmd === '/vision') return void sendMessage('open vision');
      if (cmd === '/pilot') return void sendMessage('open pilot');
      if (cmd === '/humanoid') return void sendMessage('humanoid mode');
      if (cmd === '/orb') return void sendMessage('orb mode');
      if (cmd === '/agents') return void sendMessage('open agents');
      if (cmd === '/dashboard') return void sendMessage('open dashboard');
      if (cmd === '/logs') return void sendMessage('open logs');
      if (cmd === '/sources') return void sendMessage('open sources');
      if (cmd === '/voice') return void sendMessage('learn my voice');
      if (cmd === '/dialogue') return void sendMessage('dialogue sunao');
      if (cmd === '/new') return void sendMessage('new chat');
      if (cmd.startsWith('/accent ')) {
        const color = cmd.slice('/accent '.length).trim();
        return void sendMessage(`color ${color}`);
      }
      void sendMessage(rawCmd);
    },
    [sendMessage]
  );

  const handleToggleReminder = useCallback((id: string) => {
    setReminders((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  }, []);

  const handleDeleteReminder = useCallback((id: string) => {
    setReminders((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleDeleteMemory = useCallback((id: string) => {
    setMemories((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleAddDoc = useCallback(
    (name: string, size: number, text: string) => {
      const doc: UploadedDoc = {
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        size,
        text,
        uploadedAt: Date.now(),
      };
      setDocs((prev) => [doc, ...prev]);
      showToast(`Indexed ${name}`);
      appendLog('info', 'system', `Indexed local document: ${name}`);
    },
    [appendLog, showToast]
  );

  const handleDeleteDoc = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const handleToggleTimer = useCallback(() => {
    setActiveTimer((prev) => (prev ? { ...prev, running: !prev.running } : prev));
  }, []);

  const handleClearTimer = useCallback(() => {
    setActiveTimer(null);
  }, []);

  const updateActionStatus = useCallback(
    (actionId: string, nextStatus: 'approved' | 'rejected') => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (!msg.pendingActions?.some((a) => a.id === actionId)) return msg;
          return {
            ...msg,
            pendingActions: msg.pendingActions.map((a) =>
              a.id === actionId ? { ...a, status: nextStatus } : a
            ),
          };
        })
      );
    },
    []
  );

  const handleApproveAction = useCallback(
    (action: PendingAction) => {
      if (action.tool === 'create_reminder') {
        handleAddReminder(
          String(action.args.title || ''),
          String(action.args.dueLabel || 'Anytime'),
          (action.args.priority as PriorityLevel) || 'normal'
        );
      } else if (action.tool === 'save_memory') {
        handleAddMemory(
          String(action.args.note || ''),
          (action.args.category as MemoryCategory) || 'fact'
        );
      } else if (action.tool === 'start_timer') {
        handleStartTimer(
          Number(action.args.seconds) || 60,
          String(action.args.label || 'Voice timer')
        );
      } else if (action.tool === 'open_quick_tool') {
        const target = String(action.args.target || '');
        if (target === 'vision') setActiveTab('vision');
        else if (target === 'settings') setActiveTab('settings');
        else if (target === 'brief' || target === 'reminders' || target === 'memory') {
          setSourcesSubTab(target);
          setActiveTab('sources');
        }
      }
      updateActionStatus(action.id, 'approved');
      appendLog('info', 'tool', `Approved action: ${action.title}`);
    },
    [appendLog, handleAddMemory, handleAddReminder, handleStartTimer, updateActionStatus]
  );

  const handleRejectAction = useCallback(
    (actionId: string) => {
      updateActionStatus(actionId, 'rejected');
      appendLog('warn', 'tool', 'User dismissed a proposed action.');
      showToast('Action dismissed');
    },
    [appendLog, showToast, updateActionStatus]
  );

  const handleGenerateBrief = useCallback(
    async (city: string) => {
      setBriefLoading(true);
      setBriefError(null);
      const started = performance.now();
      try {
        const res = await fetch('/api/ultron/brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            city,
            language: settingsRef.current.language,
            reminders: remindersRef.current
              .filter((r) => !r.done)
              .map((r) => `${r.title} (${r.dueLabel})`),
          }),
        });
        const data = (await res.json()) as {
          brief?: string;
          sources?: SourceCitation[];
          liveSearchUsed?: boolean;
          generatedAt?: string;
          error?: string;
        };
        const elapsed = Math.round(performance.now() - started);
        if (!res.ok) {
          setBriefError(data.error || 'Could not generate morning brief.');
          appendLog('error', 'ai', 'Morning brief failed.', elapsed);
          return;
        }
        setBrief({
          brief: data.brief || 'No briefing returned.',
          sources: data.sources ?? [],
          liveSearchUsed: data.liveSearchUsed,
          generatedAt: data.generatedAt || new Date().toISOString(),
          city,
        });
        appendLog('info', 'ai', `Generated morning brief for ${city}`, elapsed);
      } catch {
        setBriefError('Network error while generating your brief.');
        appendLog('error', 'ai', 'Network error during brief generation.');
      } finally {
        setBriefLoading(false);
      }
    },
    [appendLog]
  );

  // Pilot Mode Planner
  const handlePlanPilot = useCallback(
    async (goal: string) => {
      setPilotLoading(true);
      setPilotError(null);
      const started = performance.now();
      try {
        const res = await fetch('/api/ultron/pilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goal,
            language: settingsRef.current.language,
            reminders: remindersRef.current.filter((r) => !r.done).map((r) => r.title),
          }),
        });
        const data = (await res.json()) as { steps?: PilotStep[]; error?: string };
        const elapsed = Math.round(performance.now() - started);
        if (!res.ok || !Array.isArray(data.steps)) {
          setPilotError(data.error || 'Could not generate pilot plan.');
          appendLog('error', 'pilot', 'Pilot planning failed.', elapsed);
          return;
        }
        setPilotSession({
          id: `pilot_${Date.now()}`,
          goal,
          createdAt: Date.now(),
          active: true,
          steps: data.steps.map((s) => ({ ...s, status: 'pending' })),
        });
        appendLog('info', 'pilot', `Planned ${data.steps.length} pilot steps for: ${goal}`, elapsed);
      } catch {
        setPilotError('Network error while planning steps.');
        appendLog('error', 'pilot', 'Network error in Pilot mode.');
      } finally {
        setPilotLoading(false);
      }
    },
    [appendLog]
  );

  const handleApprovePilotStep = useCallback(
    (step: PilotStep) => {
      if (step.kind === 'reminder') {
        handleAddReminder(
          String(step.payload?.title || step.title),
          String(step.payload?.dueLabel || 'Today'),
          'normal'
        );
      } else if (step.kind === 'memory') {
        handleAddMemory(String(step.payload?.note || step.detail), 'work');
      } else if (step.kind === 'timer') {
        handleStartTimer(
          Number(step.payload?.seconds) || 600,
          String(step.payload?.label || step.title)
        );
      } else if (step.kind === 'brief') {
        void handleGenerateBrief(settingsRef.current.city);
      }
      setPilotSession((prev) => {
        if (!prev) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === step.id ? { ...s, status: 'approved' as const } : s
        );
        return {
          ...prev,
          active: nextSteps.some((s) => s.status === 'pending'),
          steps: nextSteps,
        };
      });
      appendLog('info', 'pilot', `Approved pilot step: ${step.title}`);
    },
    [appendLog, handleAddMemory, handleAddReminder, handleGenerateBrief, handleStartTimer]
  );

  const handleSkipPilotStep = useCallback(
    (stepId: string) => {
      setPilotSession((prev) => {
        if (!prev) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === stepId ? { ...s, status: 'skipped' as const } : s
        );
        return {
          ...prev,
          active: nextSteps.some((s) => s.status === 'pending'),
          steps: nextSteps,
        };
      });
      appendLog('warn', 'pilot', 'Skipped a pilot step.');
    },
    [appendLog]
  );

  const handleStopPilot = useCallback(() => {
    setPilotSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        active: false,
        steps: prev.steps.map((s) => (s.status === 'pending' ? { ...s, status: 'stopped' } : s)),
      };
    });
    appendLog('warn', 'pilot', 'Pilot session stopped by user.');
    showToast('Pilot stopped');
  }, [appendLog, showToast]);

  // DAG Workflow Runner (mirrors OpenUltron src/ultron/workflow/engine.py)
  const handleRunWorkflow = useCallback(
    async (wf: WorkflowDefinition, input: string) => {
      setWorkflowRunning(true);
      setWorkflowError(null);
      const started = performance.now();
      try {
        const res = await fetch('/api/ultron/workflow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workflow: wf,
            initialInput: input,
            language: settingsRef.current.language,
            reminders: remindersRef.current
              .filter((r) => !r.done)
              .map((r) => `${r.title} (${r.dueLabel})`),
            memories: memoriesRef.current.map((m) => m.note),
            docs: docsRef.current.slice(0, 3).map((d) => ({ name: d.name, text: d.text })),
          }),
        });
        const data = (await res.json()) as {
          workflowName?: string;
          success?: boolean;
          stages?: string[][];
          steps?: WorkflowRunResult['steps'];
          finalOutput?: string;
          totalDurationMs?: number;
          modelUsed?: string;
          error?: string;
        };
        const elapsed =
          typeof data.totalDurationMs === 'number'
            ? data.totalDurationMs
            : Math.round(performance.now() - started);

        if (!res.ok || !Array.isArray(data.steps)) {
          const msg = data.error || 'Workflow execution failed.';
          setWorkflowError(msg);
          appendLog('error', 'workflow', `Workflow failed (${wf.name}): ${msg}`, elapsed);
          return;
        }

        const runRecord: WorkflowRunResult = {
          id: `run_${Date.now()}`,
          workflowId: wf.id,
          workflowName: data.workflowName || wf.name,
          input,
          success: Boolean(data.success),
          stages: data.stages ?? [],
          steps: data.steps,
          finalOutput: data.finalOutput || '',
          totalDurationMs: elapsed,
          modelUsed: data.modelUsed,
          ranAt: Date.now(),
        };
        setWorkflowRuns((prev) => [runRecord, ...prev.slice(0, 14)]);
        appendLog(
          runRecord.success ? 'info' : 'warn',
          'workflow',
          `Workflow "${wf.name}" finished (${runRecord.steps.length} nodes${data.modelUsed ? `, ${data.modelUsed}` : ''})`,
          elapsed
        );
        showToast(runRecord.success ? `${wf.name} completed` : `${wf.name} stopped on gate`);
      } catch {
        setWorkflowError('Network error while running workflow.');
        appendLog('error', 'workflow', `Network error running workflow: ${wf.name}`);
      } finally {
        setWorkflowRunning(false);
      }
    },
    [appendLog, showToast]
  );

  const handleAddWorkflow = useCallback(
    (wf: WorkflowDefinition) => {
      setWorkflows((prev) => [wf, ...prev]);
      appendLog('info', 'workflow', `Imported workflow: ${wf.name}`);
      showToast(`Added "${wf.name}"`);
    },
    [appendLog, showToast]
  );

  const handleDeleteWorkflow = useCallback(
    (id: string) => {
      setWorkflows((prev) => prev.filter((w) => w.id !== id));
      showToast('Workflow removed');
    },
    [showToast]
  );

  // Agents Console
  const handleAddAgent = useCallback(
    (name: string, description: string, schedule: string, prompt: string) => {
      const next: AgentItem = {
        id: `agent_${Date.now()}`,
        name,
        description,
        schedule,
        prompt,
        enabled: true,
        runCount: 0,
      };
      setAgents((prev) => [next, ...prev]);
      appendLog('info', 'agent', `Created agent: ${name}`);
      showToast('Agent saved');
    },
    [appendLog, showToast]
  );

  const handleToggleAgent = useCallback((id: string) => {
    setAgents((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
  }, []);

  const handleDeleteAgent = useCallback((id: string) => {
    setAgents((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleRunAgent = useCallback(
    async (agent: AgentItem) => {
      setRunningAgentId(agent.id);
      const started = performance.now();
      try {
        const res = await fetch('/api/ultron/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: agent.prompt,
            history: [],
            settings: settingsRef.current,
            memories: memoriesRef.current.map((m) => m.note),
            reminders: remindersRef.current
              .filter((r) => !r.done)
              .map((r) => `${r.title} (${r.dueLabel})`),
            docs: docsRef.current.slice(0, 3).map((d) => ({ name: d.name, text: d.text })),
          }),
        });
        const data = (await res.json()) as { reply?: string; error?: string };
        const elapsed = Math.round(performance.now() - started);
        const output = res.ok ? data.reply || 'Done.' : data.error || 'Agent run failed.';
        setAgents((prev) =>
          prev.map((a) =>
            a.id === agent.id
              ? { ...a, lastRunAt: Date.now(), lastOutput: output, runCount: a.runCount + 1 }
              : a
          )
        );
        appendLog(res.ok ? 'info' : 'error', 'agent', `Ran agent: ${agent.name}`, elapsed);
        showToast(res.ok ? `${agent.name} completed` : `${agent.name} failed`);
      } catch {
        appendLog('error', 'agent', `Network error running agent: ${agent.name}`);
        showToast('Network error');
      } finally {
        setRunningAgentId(null);
      }
    },
    [appendLog, showToast]
  );

  const handleUpdateSettings = useCallback((patch: Partial<UltronSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleClearAllData = useCallback(() => {
    clearAllLocalData();
    setSettings(DEFAULT_SETTINGS);
    setReminders(DEFAULT_REMINDERS);
    setMemories(DEFAULT_MEMORIES);
    setAgents(DEFAULT_AGENTS);
    setMessages([]);
    setBrief(null);
    setLogs([]);
    setDocs([]);
    setVoiceId(null);
    setWorkflows(DEFAULT_WORKFLOWS);
    setWorkflowRuns([]);
    setPilotSession(null);
    setActiveTimer(null);
    showToast('Local data cleared');
  }, [showToast]);

  const handleToggleVoiceChat = useCallback(() => {
    if (voiceChatRef.current) {
      setVoiceChatActive(false);
      voiceChatRef.current = false;
      if (relistenTimerRef.current !== null) {
        window.clearTimeout(relistenTimerRef.current);
        relistenTimerRef.current = null;
      }
      voice.stopSpeaking();
      voice.stopListening();
      showToast('Voice chat ended');
      appendLog('info', 'voice', 'Stopped live voice-to-voice session.');
      return;
    }
    setVoiceChatActive(true);
    voiceChatRef.current = true;
    voice.stopSpeaking();
    pulseOrbBeat('wake');
    voice.startListening(false, true);
    showToast('Voice chat live — speak anytime');
    appendLog('info', 'voice', 'Started live voice-to-voice session.');
  }, [appendLog, pulseOrbBeat, showToast, voice]);

  const handleCorePress = useCallback(() => {
    if (voice.isSpeaking) {
      voice.stopSpeaking();
      // In live voice chat, tapping the orb interrupts Ultron and listens immediately
      if (voiceChatRef.current) {
        pulseOrbBeat('wake');
        voice.startListening(false, true);
      }
      return;
    }
    if (voice.isListening) {
      voice.stopListening();
      if (voiceChatRef.current) {
        setVoiceChatActive(false);
        voiceChatRef.current = false;
      }
      return;
    }
    pulseOrbBeat('wake');
    voice.startListening(voiceChatRef.current ? false : settings.handsFreeWake, voiceChatRef.current);
  }, [pulseOrbBeat, settings.handsFreeWake, voice]);

  const handleNavigate = useCallback((tab: TabId, subTab?: SourcesSubTab) => {
    setActiveTab(tab);
    if (subTab) setSourcesSubTab(subTab);
    setMoreOpen(false);
  }, []);

  const lastAssistantMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i];
    }
    return null;
  }, [messages]);

  const pendingActions = useMemo(() => {
    const out: PendingAction[] = [];
    for (const msg of messages) {
      for (const act of msg.pendingActions ?? []) {
        if ((act.status ?? 'pending') === 'pending') out.push(act);
      }
    }
    return out.slice(-3);
  }, [messages]);

  const hudPhase: HudPhase = isSending
    ? 'thinking'
    : voice.isSpeaking
    ? 'speaking'
    : voice.isListening
    ? 'listening'
    : 'idle';

  const orbState: OrbState = resolveOrbState({
    phase: hudPhase,
    effort: mapThinkingToEffort(settings.thinkingLevel),
    tools: activeToolsCount,
    wakeAt: wakeAtRef.current,
    doneAt: doneAtRef.current,
    errorAt: errorAtRef.current,
    now: orbNow,
  });

  const isMoreTabActive = MORE_DRAWER_TABS.some((t) => t.id === activeTab);

  return (
    <div className="flex min-h-dvh w-full bg-[#0A0A0D] text-[#F4F4F6]">
      <SystemPulse
        isThinking={isSending || workflowRunning}
        hasRunningAgent={runningAgentId !== null || workflowRunning}
        accentColor={accentColor}
      />
      <OfflineIndicator />

      {/* Desktop Side Rail (All 10 OpenUltron Tabs) */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:bg-[#0D0D12] lg:px-4 lg:py-6 lg:sticky lg:top-0 lg:h-dvh">
        <a
          href="#ultron"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('ultron');
          }}
          className="flex items-center gap-2.5 px-2 text-lg font-display font-bold tracking-tight text-white whitespace-nowrap"
        >
          <img
            src="/openultron/ultron-logo.png"
            alt=""
            className="h-7 w-7 shrink-0 rounded-full object-contain"
          />
          <span>OpenUltron</span>
        </a>
        <p className="mt-1 px-2 text-xs text-zinc-500">
          {settings.look === 'humanoid' ? 'Sentinel HUD' : 'Neural Core'} · PWA
        </p>

        <nav className="mt-6 flex-1 space-y-1 overflow-y-auto ultron-scroll" aria-label="Primary navigation">
          {ALL_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active ? 'text-white' : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
                style={active ? { backgroundColor: `${accentColor}26`, color: '#ffffff' } : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" style={active ? { color: accentColor } : undefined} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto pt-4 border-t border-white/[0.08] space-y-2">
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" style={{ color: accentColor }} />
            <span>Guided tour</span>
          </button>
          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        {/* Mobile Top App Bar (56px height; 56+64=120px = 14.2% of 844px) */}
        <header className="sticky top-0 z-30 flex h-[56px] items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0A0A0D]/90 px-4 backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('ultron')}
            className="flex items-center gap-2 text-base font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/openultron/ultron-logo.png"
              alt=""
              className="h-6 w-6 shrink-0 rounded-full object-contain"
            />
            <span>OpenUltron</span>
          </button>

          <div className="flex items-center gap-1.5">
            {pendingActions.length > 0 && (
              <button
                type="button"
                aria-label={`${pendingActions.length} pending approvals`}
                onClick={() => setActiveTab('ultron')}
                className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-zinc-100 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                <span
                  className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                  style={{ backgroundColor: accentColor }}
                >
                  {pendingActions.length}
                </span>
              </button>
            )}
            <PWAInstallButton compact />
          </div>
        </header>

        {/* Active View Content */}
        <main
          className={`flex-1 pb-[76px] lg:pb-6 ${
            activeTab === 'chat' ? 'flex flex-col h-[calc(100dvh-120px)] lg:h-dvh' : ''
          }`}
        >
          {activeTab === 'ultron' && (
            <UltronHudView
              orbState={orbState}
              audioLevel={voice.audioLevel}
              interimText={voice.interimText}
              voiceError={voice.voiceError}
              demoActive={demoActive}
              demoStateLabel={demoStateLabel}
              lastAssistantMessage={lastAssistantMessage}
              pendingActions={pendingActions}
              reminders={reminders}
              memoryCount={memories.length}
              trustedMemoryCount={memories.filter((m) => m.trust === 'trusted').length}
              voiceChatActive={voiceChatActive}
              recentLogs={logs}
              brief={brief}
              settings={settings}
              activeTimer={activeTimer}
              isSending={isSending}
              onCorePress={handleCorePress}
              onToggleVoiceChat={handleToggleVoiceChat}
              onSendMessage={(t) => void sendMessage(t)}
              onApproveAction={handleApproveAction}
              onRejectAction={handleRejectAction}
              onSpeakText={voice.speak}
              onToggleLook={() =>
                setSettings((prev) => ({
                  ...prev,
                  look: prev.look === 'orb' ? 'humanoid' : 'orb',
                }))
              }
              onToggleDemo={() => setDemoActive((v) => !v)}
              onDemoLabel={setDemoStateLabel}
              onToggleTimer={handleToggleTimer}
              onClearTimer={handleClearTimer}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              messages={messages}
              settings={settings}
              accentColor={accentColor}
              isSending={isSending}
              isListening={voice.isListening}
              interimText={voice.interimText}
              onSendMessage={(t) => void sendMessage(t)}
              onRunSlashCommand={handleRunSlashCommand}
              onToggleListening={handleCorePress}
              onOpenVision={() => setActiveTab('vision')}
              onSpeakText={voice.speak}
              onApproveAction={handleApproveAction}
              onRejectAction={handleRejectAction}
              onClearChat={() => {
                setMessages([]);
                showToast('Conversation cleared');
              }}
            />
          )}

          {activeTab === 'vision' && (
            <VisionView settings={settings} onSpeakText={voice.speak} />
          )}

          {activeTab === 'pilot' && (
            <PilotView
              session={pilotSession}
              loading={pilotLoading}
              error={pilotError}
              accentColor={accentColor}
              onPlanGoal={(g) => void handlePlanPilot(g)}
              onApproveStep={handleApprovePilotStep}
              onSkipStep={handleSkipPilotStep}
              onStopSession={handleStopPilot}
            />
          )}

          {activeTab === 'workflows' && (
            <WorkflowsView
              workflows={workflows}
              runs={workflowRuns}
              running={workflowRunning}
              error={workflowError}
              accentColor={accentColor}
              onRunWorkflow={(wf, input) => void handleRunWorkflow(wf, input)}
              onAddWorkflow={handleAddWorkflow}
              onDeleteWorkflow={handleDeleteWorkflow}
              onSpeakText={voice.speak}
            />
          )}

          {activeTab === 'agents' && (
            <AgentsView
              agents={agents}
              runningAgentId={runningAgentId}
              accentColor={accentColor}
              onAddAgent={handleAddAgent}
              onToggleAgent={handleToggleAgent}
              onRunAgent={(a) => void handleRunAgent(a)}
              onDeleteAgent={handleDeleteAgent}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              messages={messages}
              reminders={reminders}
              memories={memories}
              agents={agents}
              docs={docs}
              logs={logs}
              accentColor={accentColor}
            />
          )}

          {activeTab === 'sources' && (
            <DataSourcesView
              subTab={sourcesSubTab}
              onSubTabChange={setSourcesSubTab}
              reminders={reminders}
              memories={memories}
              docs={docs}
              brief={brief}
              briefLoading={briefLoading}
              briefError={briefError}
              settings={settings}
              accentColor={accentColor}
              onAddReminder={handleAddReminder}
              onToggleReminder={handleToggleReminder}
              onDeleteReminder={handleDeleteReminder}
              onAddMemory={(note, category) => handleAddMemory(note, category, 'manual', 'trusted')}
              onDeleteMemory={handleDeleteMemory}
              onSetMemoryTrust={handleSetMemoryTrust}
              onPromoteReviewed={handlePromoteReviewed}
              onImportMemories={handleImportMemories}
              onAddDoc={handleAddDoc}
              onDeleteDoc={handleDeleteDoc}
              onGenerateBrief={(city) => void handleGenerateBrief(city)}
              onSpeakText={voice.speak}
            />
          )}

          {activeTab === 'logs' && (
            <LogsView
              logs={logs}
              onClearLogs={() => {
                setLogs([]);
                showToast('Logs cleared');
              }}
            />
          )}

          {activeTab === 'started' && (
            <GetStartedView
              accentColor={accentColor}
              onNavigate={handleNavigate}
              onOpenTour={() => setTourOpen(true)}
              onTestVoice={() =>
                voice.speak(
                  settings.language === 'Hinglish'
                    ? 'Main Ultron hoon. Bataiye sir, aaj kya madad karoon?'
                    : 'I am Ultron. How can I help, sir?'
                )
              }
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              voiceId={voiceId}
              demoActive={demoActive}
              isSpeaking={voice.isSpeaking}
              isSynthLoading={voice.isSynthLoading}
              onPreviewVoice={(text) => {
                voice.speak(text);
                appendLog(
                  'info',
                  'voice',
                  `Previewed ${settings.voiceEngine === 'ultron' ? `Ultron voice (${settings.ultronVoice}, FX ${settings.ultronFx.toFixed(1)})` : 'browser speech'}`
                );
              }}
              onStopVoice={voice.stopSpeaking}
              onToggleDemo={() => {
                setDemoActive((v) => !v);
                setActiveTab('ultron');
              }}
              onUpdateSettings={handleUpdateSettings}
              onSaveVoiceId={setVoiceId}
              onClearAllData={handleClearAllData}
            />
          )}
        </main>

        {/* Mobile Fixed Bottom Tab Bar (64px height -> 56+64=120px = 14.2% of 844px) */}
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 items-center border-t border-white/[0.08] bg-[#0A0A0D]/95 backdrop-blur-md pb-safe lg:hidden"
        >
          {MOBILE_PRIMARY_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id && !moreOpen;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setActiveTab(id);
                }}
                aria-current={active ? 'page' : undefined}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer"
                style={{ color: active ? accentColor : '#71717A' }}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-label="More views"
            className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer"
            style={{ color: moreOpen || isMoreTabActive ? accentColor : '#71717A' }}
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Mobile More Bottom Drawer Sheet */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-label="More OpenUltron views"
            className="w-full rounded-t-3xl border-t border-white/12 bg-[#111118] px-4 pb-8 pt-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-sm font-display font-semibold text-white">More OpenUltron</h2>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {MORE_DRAWER_TABS.map(({ id, label, desc, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleNavigate(id)}
                    className={`flex min-h-[54px] w-full items-center gap-3 rounded-2xl border px-3.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-white/25 bg-white/[0.09]'
                        : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.06]'
                    }`}
                  >
                    <Icon
                      className="h-5 w-5 shrink-0"
                      style={{ color: active ? accentColor : '#A1A1AA' }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">{label}</p>
                      <p className="text-xs text-zinc-400 truncate">{desc}</p>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setTourOpen(true);
                  setMoreOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 text-left hover:bg-white/[0.06] cursor-pointer"
              >
                <Compass className="h-5 w-5 shrink-0" style={{ color: accentColor }} />
                <span className="text-sm font-medium text-zinc-100">Guided tour</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDemoActive((v) => !v);
                  setActiveTab('ultron');
                  setMoreOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 text-left hover:bg-white/[0.06] cursor-pointer"
              >
                <Sparkles className="h-5 w-5 shrink-0 text-zinc-300" />
                <span className="text-sm font-medium text-zinc-100">
                  {demoActive ? 'Stop 10-state tour' : 'Preview 10 orb states'}
                </span>
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-white/[0.08]">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* Interactive 6-Step OpenUltron Tour Dialog */}
      {tourOpen && (
        <UltronTour
          accentColor={accentColor}
          onClose={() => setTourOpen(false)}
          onTestVoice={() =>
            voice.speak(
              settings.language === 'Hinglish'
                ? 'Main Ultron hoon. Bataiye sir, aaj kya madad karoon?'
                : 'I am Ultron. How can I help, sir?'
            )
          }
          onOpenSettings={() => setActiveTab('settings')}
        />
      )}

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 rounded-xl border border-white/15 bg-[#1B1B24] px-4 py-2 text-xs font-medium text-white shadow-xl lg:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
