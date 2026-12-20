import { useState, type FormEvent } from 'react';
import { Bot, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { AgentItem } from '../types';

interface AgentsViewProps {
  agents: AgentItem[];
  runningAgentId: string | null;
  accentColor: string;
  onAddAgent: (name: string, description: string, schedule: string, prompt: string) => void;
  onToggleAgent: (id: string) => void;
  onRunAgent: (agent: AgentItem) => void;
  onDeleteAgent: (id: string) => void;
}

export function AgentsView({
  agents,
  runningAgentId,
  accentColor,
  onAddAgent,
  onToggleAgent,
  onRunAgent,
  onDeleteAgent,
}: AgentsViewProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [schedule, setSchedule] = useState('Daily · 9:00 AM');
  const [prompt, setPrompt] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    onAddAgent(name.trim(), desc.trim() || 'Custom autonomous workflow.', schedule.trim() || 'On demand', prompt.trim());
    setName('');
    setDesc('');
    setPrompt('');
    setCreating(false);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-display font-semibold text-white">Agents</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            {agents.filter((a) => a.enabled).length} enabled · {agents.length} total workflows
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-white cursor-pointer"
          style={{ backgroundColor: accentColor }}
        >
          <Plus className="h-4 w-4" />
          <span>{creating ? 'Close form' : 'New agent'}</span>
        </button>
      </div>

      {creating && (
        <form onSubmit={handleSubmit} className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-3">
          <h2 className="text-sm font-display font-semibold text-white">Create agent workflow</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Agent name (e.g. Evening Recap)"
              aria-label="Agent name"
              className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
            />
            <input
              type="text"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              placeholder="Schedule label"
              aria-label="Agent schedule"
              className="min-h-[44px] rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
            />
          </div>
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Short description"
            aria-label="Agent description"
            className="min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
          />
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Instruction executed when this agent runs…"
            aria-label="Agent prompt"
            className="w-full rounded-xl border border-white/12 bg-[#0C0C11] p-3 text-sm text-white focus:border-white/35 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!name.trim() || !prompt.trim()}
            className="min-h-[44px] rounded-xl px-5 text-sm font-medium text-white disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            Save agent
          </button>
        </form>
      )}

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        {agents.map((agent) => {
          const isRunning = runningAgentId === agent.id;
          return (
            <article
              key={agent.id}
              className="flex flex-col rounded-3xl border border-white/[0.08] bg-[#111117] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-zinc-200">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-display font-semibold text-white truncate">
                      {agent.name}
                    </h2>
                    <p className="text-xs text-zinc-500">
                      {agent.schedule} · {agent.runCount} runs
                    </p>
                  </div>
                </div>
                <span className={`text-xs font-medium ${agent.enabled ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {agent.enabled ? 'Active' : 'Paused'}
                </span>
              </div>

              <p className="mt-3 text-sm text-zinc-300">{agent.description}</p>
              <p className="mt-2 text-xs text-zinc-500 line-clamp-2">{agent.prompt}</p>

              {agent.lastOutput && (
                <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0C0C11] p-3">
                  <p className="text-[11px] text-zinc-500">
                    Last run · {agent.lastRunAt ? new Date(agent.lastRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
                    {agent.lastOutput}
                  </p>
                </div>
              )}

              <div className="mt-auto pt-4 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => onRunAgent(agent)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: accentColor }}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{isRunning ? 'Running…' : 'Run now'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAgent(agent.id)}
                  aria-label={agent.enabled ? `Pause ${agent.name}` : `Enable ${agent.name}`}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
                >
                  {agent.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{agent.enabled ? 'Pause' : 'Resume'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteAgent(agent.id)}
                  aria-label={`Delete ${agent.name}`}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-500 hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
