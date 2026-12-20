import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CalendarDays,
  Check,
  Download,
  ExternalLink,
  FileText,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  StickyNote,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  MemoryCategory,
  MemoryItem,
  MemoryTrust,
  MorningBriefData,
  PriorityLevel,
  Reminder,
  SourcesSubTab,
  UltronSettings,
  UploadedDoc,
} from '../types';
import {
  filterReminders,
  getHostLabel,
  isSafeExternalUrl,
} from '../utils/ultronLogic';
import {
  exportFactsJsonl,
  MAX_FACTS_CAPACITY,
  MEMORY_FACTS_FILENAME,
} from '../lib/factStore';

interface DataSourcesViewProps {
  subTab: SourcesSubTab;
  onSubTabChange: (t: SourcesSubTab) => void;
  reminders: Reminder[];
  memories: MemoryItem[];
  docs: UploadedDoc[];
  brief: MorningBriefData | null;
  briefLoading: boolean;
  briefError: string | null;
  settings: UltronSettings;
  accentColor: string;
  onAddReminder: (title: string, dueLabel: string, priority: PriorityLevel) => void;
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onAddMemory: (note: string, category: MemoryCategory) => void;
  onDeleteMemory: (id: string) => void;
  onSetMemoryTrust: (id: string, trust: MemoryTrust) => void;
  onPromoteReviewed: () => void;
  onImportMemories: (rawContent: string) => void;
  onAddDoc: (name: string, size: number, text: string) => void;
  onDeleteDoc: (id: string) => void;
  onGenerateBrief: (city: string) => void;
  onSpeakText: (text: string) => void;
}

const TABS: Array<{ id: SourcesSubTab; label: string }> = [
  { id: 'reminders', label: 'Reminders' },
  { id: 'memory', label: 'Memory' },
  { id: 'brief', label: 'Brief' },
  { id: 'docs', label: 'Docs' },
  { id: 'connectors', label: 'Connectors' },
];

const CONNECTORS = [
  { name: 'Gmail', desc: 'Read & draft emails with approval before sending.', icon: Mail },
  { name: 'Google Calendar', desc: 'Review upcoming events and daily schedule.', icon: CalendarDays },
  { name: 'Telegram', desc: 'Send voice notes from your phone and get voice replies.', icon: MessageCircle },
  { name: 'Local Notes', desc: 'Use the Memory Vault and Docs tabs for offline context.', icon: StickyNote },
];

export function DataSourcesView({
  subTab,
  onSubTabChange,
  reminders,
  memories,
  docs,
  brief,
  briefLoading,
  briefError,
  settings,
  accentColor,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onAddMemory,
  onDeleteMemory,
  onSetMemoryTrust,
  onPromoteReviewed,
  onImportMemories,
  onAddDoc,
  onDeleteDoc,
  onGenerateBrief,
  onSpeakText,
}: DataSourcesViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const memImportRef = useRef<HTMLInputElement | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remDue, setRemDue] = useState('Today · 6:00 PM');
  const [remPriority, setRemPriority] = useState<PriorityLevel>('normal');
  const [remFilter, setRemFilter] = useState<'all' | 'active' | 'done'>('all');

  const [memNote, setMemNote] = useState('');
  const [memCategory, setMemCategory] = useState<MemoryCategory>('preference');
  const [memQuery, setMemQuery] = useState('');
  const [memTrustFilter, setMemTrustFilter] = useState<'all' | MemoryTrust>('all');

  const [cityInput, setCityInput] = useState(settings.city);
  const [docError, setDocError] = useState<string | null>(null);

  const visibleReminders = filterReminders(reminders, remFilter);
  const visibleMemories = memories.filter((m) => {
    const matchesTrust = memTrustFilter === 'all' || m.trust === memTrustFilter;
    const text = m.text || m.note;
    const matchesQuery = !memQuery.trim() || text.toLowerCase().includes(memQuery.toLowerCase());
    return matchesTrust && matchesQuery;
  });
  const trustedCount = memories.filter((m) => m.trust === 'trusted').length;
  const reviewedCount = memories.filter((m) => m.trust === 'reviewed').length;
  const autoCount = memories.filter((m) => m.trust === 'auto').length;

  const handleRemSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    onAddReminder(remTitle, remDue, remPriority);
    setRemTitle('');
  };

  const handleMemSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!memNote.trim()) return;
    onAddMemory(memNote, memCategory);
    setMemNote('');
  };

  const handleDocUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocError(null);
    if (file.size > 200_000) {
      setDocError('Please upload text files smaller than 200 KB for local browser storage.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text.trim()) {
        setDocError('File appears empty.');
        return;
      }
      onAddDoc(file.name, file.size, text.slice(0, 6000));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportMemories = () => {
    const blob = new Blob([JSON.stringify(memories, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'openultron-memory-vault.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJsonl = () => {
    const jsonl = exportFactsJsonl(memories);
    const blob = new Blob([jsonl + (jsonl ? '\n' : '')], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = MEMORY_FACTS_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonlFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportMemories(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="pb-4 border-b border-white/[0.08]">
        <h1 className="text-xl font-display font-semibold text-white">Data sources & memory</h1>
        <p className="mt-0.5 text-xs text-zinc-400">
          Reminders · Memory vault · Morning brief · Local documents · Connectors
        </p>

        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              onClick={() => onSubTabChange(t.id)}
              className={`min-h-[40px] shrink-0 rounded-xl px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                subTab === t.id
                  ? 'text-white'
                  : 'border border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
              }`}
              style={subTab === t.id ? { backgroundColor: accentColor } : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* REMINDERS */}
      {subTab === 'reminders' && (
        <div className="mt-5 space-y-4">
          <form onSubmit={handleRemSubmit} className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <h2 className="text-sm font-display font-semibold text-white">Add reminder</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="e.g. Call dentist, buy milk"
                aria-label="Reminder title"
                className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white sm:col-span-6 focus:border-white/35 focus:outline-none"
              />
              <input
                type="text"
                value={remDue}
                onChange={(e) => setRemDue(e.target.value)}
                aria-label="Reminder due time"
                className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white sm:col-span-3 focus:border-white/35 focus:outline-none"
              />
              <select
                value={remPriority}
                onChange={(e) => setRemPriority(e.target.value as PriorityLevel)}
                aria-label="Reminder priority"
                className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white sm:col-span-3 focus:border-white/35 focus:outline-none"
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={!remTitle.trim()}
              className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-white disabled:opacity-40 cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              <Plus className="h-4 w-4" />
              <span>Save reminder</span>
            </button>
          </form>

          <div className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-zinc-400">
                {reminders.filter((r) => !r.done).length} active · {reminders.filter((r) => r.done).length} done
              </p>
              <div className="flex gap-1 rounded-lg bg-[#191922] p-1">
                {(['all', 'active', 'done'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setRemFilter(f)}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-medium capitalize cursor-pointer ${
                      remFilter === f ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <ul className="mt-3 divide-y divide-white/[0.06]">
              {visibleReminders.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => onToggleReminder(r.id)}
                    aria-label={r.done ? `Mark "${r.title}" active` : `Mark "${r.title}" complete`}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border cursor-pointer ${
                      r.done
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/15 bg-white/[0.03] text-transparent hover:border-white/40'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${r.done ? 'line-through text-zinc-500' : 'text-zinc-100'}`}>{r.title}</p>
                    <p className="text-xs text-zinc-500">{r.dueLabel} · {r.priority}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteReminder(r.id)}
                    aria-label={`Delete reminder "${r.title}"`}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-500 hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* MEMORY (OpenUltron LocalFactStore / memory_facts.jsonl) */}
      {subTab === 'memory' && (
        <div className="mt-5 space-y-4">
          <form onSubmit={handleMemSubmit} className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-semibold text-white">
                  LocalFactStore · <span className="font-mono text-xs text-zinc-400">{MEMORY_FACTS_FILENAME}</span>
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Mirrors OpenUltron / OpenJarvis schema (<code className="font-mono text-[11px] text-zinc-300">text</code>, <code className="font-mono text-[11px] text-zinc-300">source</code>, <code className="font-mono text-[11px] text-zinc-300">created_at</code>, <code className="font-mono text-[11px] text-zinc-300">trust</code>) with keyword + recency + trust retrieval.
                </p>
              </div>
              <p className="font-mono text-xs text-zinc-400">
                {memories.length}/{MAX_FACTS_CAPACITY} facts
              </p>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl border border-white/[0.07] bg-[#0C0C11] px-3 py-2">
                <span className="text-zinc-500">Trusted</span>
                <p className="font-mono text-sm text-emerald-300">{trustedCount}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-[#0C0C11] px-3 py-2">
                <span className="text-zinc-500">Reviewed</span>
                <p className="font-mono text-sm text-amber-300">{reviewedCount}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-[#0C0C11] px-3 py-2">
                <span className="text-zinc-500">Auto</span>
                <p className="font-mono text-sm text-zinc-200">{autoCount}</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                value={memNote}
                onChange={(e) => setMemNote(e.target.value)}
                placeholder="Durable fact or preference (saved as trusted)…"
                aria-label="Memory note"
                className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white sm:col-span-9 focus:border-white/35 focus:outline-none"
              />
              <select
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                aria-label="Memory category"
                className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white sm:col-span-3 focus:border-white/35 focus:outline-none"
              >
                <option value="preference">Preference</option>
                <option value="fact">Fact</option>
                <option value="work">Work</option>
                <option value="personal">Personal</option>
              </select>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={!memNote.trim()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-white disabled:opacity-40 cursor-pointer"
                style={{ backgroundColor: accentColor }}
              >
                <Plus className="h-4 w-4" />
                <span>Save trusted fact</span>
              </button>
              <button
                type="button"
                onClick={handleExportJsonl}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.08] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Export JSONL</span>
              </button>
              <button
                type="button"
                onClick={() => memImportRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.08] cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>Import JSONL</span>
              </button>
              <input
                ref={memImportRef}
                type="file"
                accept=".jsonl,.ndjson,.json,application/json,text/plain"
                onChange={handleImportJsonlFile}
                className="hidden"
                aria-label="Import memory_facts.jsonl file"
              />
              <button
                type="button"
                onClick={handleExportMemories}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.02] px-3.5 text-xs text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>JSON</span>
              </button>
              {reviewedCount > 0 && (
                <button
                  type="button"
                  onClick={onPromoteReviewed}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Promote reviewed ({reviewedCount})</span>
                </button>
              )}
            </div>
          </form>

          <div className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={memQuery}
                  onChange={(e) => setMemQuery(e.target.value)}
                  placeholder="Search facts…"
                  aria-label="Search memories"
                  className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0C0C11] pl-10 pr-4 text-sm text-white focus:border-white/35 focus:outline-none"
                />
              </div>
              <div className="flex gap-1 rounded-lg bg-[#191922] p-1">
                {(['all', 'trusted', 'reviewed', 'auto'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setMemTrustFilter(tier)}
                    className={`min-h-[34px] rounded-md px-2.5 text-xs font-medium capitalize cursor-pointer ${
                      memTrustFilter === tier ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>
            </div>

            {visibleMemories.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">No facts match this filter.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {visibleMemories.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-zinc-100">{m.text || m.note}</p>
                      <p className="mt-1 font-mono text-[11px] text-zinc-500">
                        <span
                          className={
                            m.trust === 'trusted'
                              ? 'text-emerald-400'
                              : m.trust === 'reviewed'
                              ? 'text-amber-300'
                              : 'text-zinc-400'
                          }
                        >
                          trust:{m.trust}
                        </span>
                        {' · '}src:{m.source}
                        {' · '}{m.category}
                        {' · '}{new Date((m.created_at || m.createdAt / 1000) * 1000).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {m.trust !== 'trusted' && (
                        <button
                          type="button"
                          onClick={() => onSetMemoryTrust(m.id, 'trusted')}
                          aria-label={`Mark "${m.text || m.note}" as trusted`}
                          title="Promote to trusted"
                          className="flex min-h-[40px] items-center gap-1 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Trust</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label={`Delete memory "${m.text || m.note}"`}
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-zinc-500 hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* BRIEF */}
      {subTab === 'brief' && (
        <div className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="sources-brief-city" className="block text-xs text-zinc-400">
                City
              </label>
              <input
                id="sources-brief-city"
                type="text"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={briefLoading}
              onClick={() => onGenerateBrief(cityInput.trim() || settings.city)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-medium text-white disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              <RefreshCw className={`h-4 w-4 ${briefLoading ? 'animate-spin' : ''}`} />
              <span>{briefLoading ? 'Generating…' : brief ? 'Refresh brief' : 'Generate brief'}</span>
            </button>
          </div>
          {briefError && <p className="mt-3 text-xs text-rose-300">{briefError}</p>}
          {brief && (
            <div className="mt-5 border-t border-white/[0.08] pt-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-zinc-400">
                  {brief.city} · {new Date(brief.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {brief.liveSearchUsed === false ? ' · Focus brief (live web search unavailable)' : ''}
                </p>
                <button
                  type="button"
                  onClick={() => onSpeakText(brief.brief)}
                  aria-label="Read brief aloud"
                  className="flex min-h-[44px] min-w-[44px] -mt-2 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap">{brief.brief}</p>
              {brief.sources.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/[0.06] pt-3">
                  {brief.sources
                    .filter((s) => isSafeExternalUrl(s.url))
                    .map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-zinc-300 hover:text-white"
                      >
                        <span>{src.title ? src.title.slice(0, 32) : getHostLabel(src.url)}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* DOCS */}
      {subTab === 'docs' && (
        <div className="mt-5 space-y-4">
          <div className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            <h2 className="text-sm font-display font-semibold text-white">Index local documents</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Upload `.txt`, `.md`, or `.json` files stored privately in your browser so Ultron can answer questions over them.
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.json,text/plain,text/markdown,application/json"
              onChange={handleDocUpload}
              className="hidden"
              aria-label="Upload local text document"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium text-white cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              <Upload className="h-4 w-4" />
              <span>Upload document</span>
            </button>
            {docError && <p className="mt-2 text-xs text-rose-300">{docError}</p>}
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
            {docs.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">No documents indexed yet.</p>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div className="min-w-0">
                        <p className="text-sm text-zinc-100 truncate">{d.name}</p>
                        <p className="text-xs text-zinc-500">
                          {Math.max(1, Math.round(d.size / 1024))} KB · {d.text.slice(0, 80)}…
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteDoc(d.id)}
                      aria-label={`Delete document "${d.name}"`}
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-500 hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* CONNECTORS */}
      {subTab === 'connectors' && (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {CONNECTORS.map(({ name, desc, icon: Icon }) => (
            <div key={name} className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] text-zinc-200">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-display font-semibold text-white">{name}</h2>
                </div>
                <span className="text-xs text-zinc-500">
                  {name === 'Local Notes' ? 'Built in' : 'Not connected'}
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-zinc-400">{desc}</p>
              {name !== 'Local Notes' && (
                <p className="mt-3 text-[11px] text-zinc-500">
                  External account linking requires desktop server OAuth configuration from the full OpenUltron PC repo.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
