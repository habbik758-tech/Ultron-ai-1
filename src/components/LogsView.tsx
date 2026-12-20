import { useState } from 'react';
import { Copy, Download, Trash2 } from 'lucide-react';
import type { LogEntry } from '../types';

interface LogsViewProps {
  logs: LogEntry[];
  onClearLogs: () => void;
}

export function LogsView({ logs, onClearLogs }: LogsViewProps) {
  const [filter, setFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [copied, setCopied] = useState(false);

  const visible = filter === 'all' ? logs : logs.filter((l) => l.level === filter);

  const formatLine = (l: LogEntry) => {
    const t = new Date(l.timestamp).toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return `${t} [${l.level}] [${l.category}] ${l.message}${l.latencyMs ? ` (${l.latencyMs}ms)` : ''}`;
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(visible.map(formatLine).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(visible, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'openultron-logs.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-display font-semibold text-white">Logs</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            {logs.length} trace events · Instant commands, AI latency, approvals, and agent runs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-zinc-300 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <div className="mt-4 flex gap-1.5">
        {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
          <button
            key={lvl}
            type="button"
            onClick={() => setFilter(lvl)}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-medium capitalize cursor-pointer ${
              filter === lvl ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {lvl}
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-3xl border border-white/[0.08] bg-[#0B0B10] p-4 font-mono text-xs">
        {visible.length === 0 ? (
          <p className="py-10 text-center font-sans text-sm text-zinc-500">
            No log entries match this filter.
          </p>
        ) : (
          <ul className="space-y-1.5 overflow-x-auto">
            {visible.slice().reverse().map((l) => (
              <li
                key={l.id}
                className={`whitespace-pre-wrap break-words ${
                  l.level === 'error'
                    ? 'text-rose-300'
                    : l.level === 'warn'
                    ? 'text-amber-300'
                    : 'text-zinc-300'
                }`}
              >
                {formatLine(l)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
