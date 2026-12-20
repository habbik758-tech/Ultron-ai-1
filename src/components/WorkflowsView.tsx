import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  GitBranch,
  Layers,
  Loader2,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  executionStages,
  GITHUB_CI_WORKFLOWS,
  parseWorkflowToml,
  type WorkflowDefinition,
  type WorkflowNodeType,
  type WorkflowRunResult,
  type WorkflowStepResult,
} from '../lib/workflowEngine';

interface WorkflowsViewProps {
  workflows: WorkflowDefinition[];
  runs: WorkflowRunResult[];
  running: boolean;
  error: string | null;
  accentColor: string;
  onRunWorkflow: (wf: WorkflowDefinition, input: string) => void;
  onAddWorkflow: (wf: WorkflowDefinition) => void;
  onDeleteWorkflow: (id: string) => void;
  onSpeakText: (text: string) => void;
}

const SAMPLE_TOML = `[workflow]
name = "Quick Summary Flow"
description = "Draft and enforce a concise length gate."

[[workflow.nodes]]
id = "draft"
type = "agent"
label = "Draft Notes"
agent = "simple"
prompt = "Summarize the topic in 3 short bullet points."

[[workflow.nodes]]
id = "gate"
type = "condition"
label = "Length Gate"
condition_expr = "min_len:20"

[[workflow.edges]]
source = "draft"
target = "gate"`;

function NodeIcon({ type, color }: { type: WorkflowNodeType; color: string }) {
  if (type === 'tool') return <Wrench className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
  if (type === 'condition') return <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
  if (type === 'transform') return <Layers className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
  return <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
}

export function WorkflowsView({
  workflows,
  runs,
  running,
  error,
  accentColor,
  onRunWorkflow,
  onAddWorkflow,
  onDeleteWorkflow,
  onSpeakText,
}: WorkflowsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(() => workflows[0]?.id ?? '');
  const [input, setInput] = useState('OpenUltron local-first voice AI roadmap');
  const [showImport, setShowImport] = useState(false);
  const [tomlText, setTomlText] = useState(SAMPLE_TOML);
  const [tomlError, setTomlError] = useState<string | null>(null);
  const [showCiList, setShowCiList] = useState(false);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);

  const selected = useMemo(
    () => workflows.find((w) => w.id === selectedId) ?? workflows[0],
    [workflows, selectedId]
  );

  const stages = useMemo(() => {
    if (!selected) return [];
    try {
      return executionStages(selected);
    } catch {
      return [];
    }
  }, [selected]);

  const latestRunForSelected = useMemo(
    () => runs.find((r) => r.workflowId === selected?.id) ?? null,
    [runs, selected]
  );

  const stepByNodeId = useMemo(() => {
    const map = new Map<string, WorkflowStepResult>();
    for (const s of latestRunForSelected?.steps ?? []) {
      map.set(s.nodeId, s);
    }
    return map;
  }, [latestRunForSelected]);

  const handleImportToml = () => {
    setTomlError(null);
    const parsed = parseWorkflowToml(tomlText);
    if (parsed.error || !parsed.workflow) {
      setTomlError(parsed.error || 'Could not parse workflow TOML.');
      return;
    }
    onAddWorkflow(parsed.workflow);
    setSelectedId(parsed.workflow.id);
    setShowImport(false);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 lg:py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-display font-semibold text-white">Workflows</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Parallel DAG workflow engine ported from{' '}
            <span className="font-mono text-zinc-300">src/ultron/workflow/</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.09] cursor-pointer"
        >
          <Plus className="h-4 w-4" style={{ color: accentColor }} />
          <span>{showImport ? 'Close TOML' : 'Import TOML'}</span>
        </button>
      </div>

      {/* TOML Importer */}
      {showImport && (
        <section className="mt-4 rounded-3xl border border-white/12 bg-[#111118] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-white">
              Import OpenUltron TOML workflow
            </h2>
            <Code2 className="h-4 w-4 text-zinc-400" />
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Paste any <span className="font-mono text-zinc-300">[[workflow.nodes]]</span> /{' '}
            <span className="font-mono text-zinc-300">[[workflow.edges]]</span> graph (supports{' '}
            <span className="font-mono text-zinc-300">agent</span>,{' '}
            <span className="font-mono text-zinc-300">tool</span>,{' '}
            <span className="font-mono text-zinc-300">condition</span>, and{' '}
            <span className="font-mono text-zinc-300">transform</span>).
          </p>
          <textarea
            value={tomlText}
            onChange={(e) => setTomlText(e.target.value)}
            rows={10}
            aria-label="Workflow TOML definition"
            className="mt-3 w-full rounded-2xl border border-white/10 bg-[#0A0A0F] p-3 font-mono text-xs text-zinc-100 outline-none focus:border-white/30"
          />
          {tomlError && <p className="mt-2 text-xs text-rose-400">{tomlError}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="min-h-[40px] rounded-xl border border-white/10 px-4 text-xs text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImportToml}
              className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              Validate & Add
            </button>
          </div>
        </section>
      )}

      {/* Template Picker */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {workflows.map((wf) => {
          const active = wf.id === selected?.id;
          return (
            <button
              key={wf.id}
              type="button"
              onClick={() => setSelectedId(wf.id)}
              className={`group relative flex min-h-[76px] flex-col items-start justify-between rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                active
                  ? 'border-white/25 bg-white/[0.08]'
                  : 'border-white/[0.07] bg-[#111117] hover:bg-white/[0.04]'
              }`}
              style={active ? { borderColor: `${accentColor}99` } : undefined}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <p className="text-sm font-semibold text-white">{wf.name}</p>
                {!wf.builtIn && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Delete ${wf.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteWorkflow(wf.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.stopPropagation();
                        onDeleteWorkflow(wf.id);
                      }
                    }}
                    className="rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">{wf.description}</p>
            </button>
          );
        })}
      </div>

      {/* Selected Workflow Runner + Parallel Stage Graph */}
      {selected && (
        <section className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1">
              <span className="text-xs font-medium text-zinc-300">Workflow input</span>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Enter a topic, goal, or code snippet..."
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/12 bg-[#0B0B10] px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
              />
            </label>
            <button
              type="button"
              disabled={running}
              onClick={() => onRunWorkflow(selected, input)}
              className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Running stages…</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>Run workflow</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Parallel Execution Stages DAG */}
          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Execution stages ({stages.length})
              </h2>
              {latestRunForSelected && (
                <span className="font-mono text-[11px] text-zinc-400">
                  Last run · {(latestRunForSelected.totalDurationMs / 1000).toFixed(1)}s
                  {latestRunForSelected.modelUsed ? ` · ${latestRunForSelected.modelUsed}` : ''}
                </span>
              )}
            </div>

            {stages.map((stageNodeIds, idx) => {
              const isParallel = stageNodeIds.length > 1;
              return (
                <div key={idx} className="rounded-2xl border border-white/[0.06] bg-[#0B0B10] p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[11px] text-zinc-400">
                      Stage {idx + 1}
                      {isParallel ? ' · parallel execution' : ' · sequential'}
                    </span>
                  </div>

                  <div
                    className={`grid gap-2.5 ${
                      stageNodeIds.length >= 3
                        ? 'grid-cols-1 sm:grid-cols-3'
                        : stageNodeIds.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {stageNodeIds.map((nid) => {
                      const node = selected.nodes.find((n) => n.id === nid);
                      if (!node) return null;
                      const step = stepByNodeId.get(nid);
                      const isExpanded = expandedStep === nid;

                      return (
                        <div
                          key={nid}
                          className="rounded-xl border border-white/[0.08] bg-[#14141C] p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <NodeIcon type={node.nodeType} color={accentColor} />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-white">
                                  {node.label}
                                </p>
                                <p className="font-mono text-[10px] text-zinc-500">
                                  {node.nodeType} · {node.id}
                                </p>
                              </div>
                            </div>
                            {step ? (
                              step.success ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                              ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                              )
                            ) : running ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-500" />
                            ) : null}
                          </div>

                          {step && (
                            <div className="mt-2 border-t border-white/[0.06] pt-2">
                              <button
                                type="button"
                                onClick={() => setExpandedStep(isExpanded ? null : nid)}
                                className="flex w-full items-center justify-between text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                              >
                                <span className="font-mono">{step.durationMs}ms</span>
                                <span className="inline-flex items-center gap-0.5">
                                  {isExpanded ? 'Hide' : 'Output'}
                                  {isExpanded ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                </span>
                              </button>
                              {isExpanded && (
                                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-zinc-200">
                                  {step.output}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Final Output */}
          {latestRunForSelected && (
            <div className="mt-5 rounded-2xl border border-white/10 bg-[#15151E] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                <span className="text-xs font-semibold text-white">Final workflow output</span>
                <button
                  type="button"
                  onClick={() => onSpeakText(latestRunForSelected.finalOutput)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-100 hover:bg-white/[0.1] cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" style={{ color: accentColor }} />
                  <span>Speak with Ultron voice</span>
                </button>
              </div>
              <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                {latestRunForSelected.finalOutput}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Repo GitHub Actions CI/CD Workflows Reference */}
      <section className="mt-5 rounded-3xl border border-white/[0.08] bg-[#111117] p-5">
        <button
          type="button"
          onClick={() => setShowCiList((v) => !v)}
          className="flex w-full items-center justify-between text-left cursor-pointer"
        >
          <div>
            <h2 className="text-sm font-display font-semibold text-white">
              OpenUltron CI/CD workflows (.github/workflows)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              All {GITHUB_CI_WORKFLOWS.length} automation pipelines in the upstream GitHub repo
            </p>
          </div>
          {showCiList ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          )}
        </button>

        {showCiList && (
          <ul className="mt-3 divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {GITHUB_CI_WORKFLOWS.map((ci) => (
              <li key={ci.file} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-mono text-xs text-zinc-200">.github/workflows/{ci.file}</span>
                <span className="text-xs text-zinc-400">{ci.purpose}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
