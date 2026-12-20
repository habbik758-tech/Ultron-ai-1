import { useState, type FormEvent } from 'react';
import { Check, Crosshair, Play, SkipForward, Square } from 'lucide-react';
import type { PilotSession, PilotStep } from '../types';

interface PilotViewProps {
  session: PilotSession | null;
  loading: boolean;
  error: string | null;
  accentColor: string;
  onPlanGoal: (goal: string) => void;
  onApproveStep: (step: PilotStep) => void;
  onSkipStep: (stepId: string) => void;
  onStopSession: () => void;
}

const PILOT_PRESETS = [
  'Plan my evening study routine with reminders and a focus timer',
  'Organize a quick morning health checklist for tomorrow',
  'Prepare reminders for paying monthly bills and saving receipts',
];

export function PilotView({
  session,
  loading,
  error,
  accentColor,
  onPlanGoal,
  onApproveStep,
  onSkipStep,
  onStopSession,
}: PilotViewProps) {
  const [goal, setGoal] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = goal.trim();
    if (!clean || loading) return;
    onPlanGoal(clean);
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="pb-4 border-b border-white/[0.08]">
        <h1 className="text-xl font-display font-semibold text-white">Pilot mode</h1>
        <p className="mt-0.5 text-xs text-zinc-400">
          Multi-step action planner with explicit approval on every step · Press Stop or Esc twice to halt
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
        <label htmlFor="pilot-goal-input" className="block text-sm font-display font-semibold text-white">
          Describe your goal
        </label>
        <p className="mt-1 text-xs text-zinc-400">
          OpenUltron breaks your goal into sequential mobile actions (reminders, memories, timers, brief) before running anything.
        </p>
        <textarea
          id="pilot-goal-input"
          rows={3}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="e.g. Plan my Sunday reset with 2 reminders and a 25 minute cleanup timer"
          className="mt-3 w-full rounded-xl border border-white/12 bg-[#0C0C11] p-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-white/35 focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          {PILOT_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setGoal(p)}
              className="min-h-[40px] rounded-xl border border-white/10 bg-white/[0.03] px-3 text-left text-xs text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="submit"
            disabled={!goal.trim() || loading}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-sm font-medium text-white disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            <Crosshair className="h-4 w-4" />
            <span>{loading ? 'Planning steps…' : 'Plan steps'}</span>
          </button>

          {session?.active && (
            <button
              type="button"
              onClick={onStopSession}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-4 text-sm font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
            >
              <Square className="h-4 w-4" />
              <span>Stop pilot</span>
            </button>
          )}
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </p>
        )}
      </form>

      {session && (
        <section className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
            <div>
              <h2 className="text-sm font-display font-semibold text-white">{session.goal}</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                {session.steps.filter((s) => s.status === 'approved').length}/{session.steps.length} approved ·{' '}
                {session.active ? 'Waiting for approval' : 'Halted'}
              </p>
            </div>
          </div>

          {session.steps.length === 0 ? (
            <p className="py-6 text-sm text-zinc-500">No steps generated for this goal.</p>
          ) : (
            <ol className="mt-3 space-y-3">
              {session.steps.map((step, idx) => (
                <li
                  key={step.id}
                  className="rounded-2xl border border-white/[0.08] bg-[#15151E] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-zinc-400">
                        {String(idx + 1).padStart(2, '0')} · {step.kind}
                      </p>
                      <h3 className="mt-0.5 text-sm font-semibold text-white">{step.title}</h3>
                      <p className="mt-1 text-xs text-zinc-400">{step.detail}</p>
                    </div>
                    <span
                      className={`text-xs font-medium capitalize shrink-0 ${
                        step.status === 'approved'
                          ? 'text-emerald-400'
                          : step.status === 'skipped' || step.status === 'stopped'
                          ? 'text-zinc-500'
                          : 'text-amber-300'
                      }`}
                    >
                      {step.status}
                    </span>
                  </div>

                  {step.status === 'pending' && session.active && (
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onApproveStep(step)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: accentColor }}
                      >
                        {step.kind === 'note' ? <Check className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        <span>Approve & run</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSkipStep(step.id)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-medium text-zinc-300 hover:bg-white/[0.09] cursor-pointer"
                      >
                        <SkipForward className="h-4 w-4" />
                        <span>Skip</span>
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
