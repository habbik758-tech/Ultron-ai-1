import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  ACCENTS,
  type AccentKey,
  type AssistantMode,
  type Language,
  type Look,
  type OrbStyle,
  type PersonaMode,
  type ThinkingLevel,
  type UltronSettings,
  type UltronVoiceName,
  type VoiceEngine,
  type VoiceIdProfile,
} from '../types';
import {
  DEFAULT_ULTRON_DISLIKES,
  DEFAULT_ULTRON_LIKES,
  PERSONA_META,
  pickSignatureDialogue,
} from '../lib/ultronPersona';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  settings: UltronSettings;
  voiceId: VoiceIdProfile | null;
  demoActive: boolean;
  isSpeaking: boolean;
  isSynthLoading: boolean;
  onPreviewVoice: (text: string) => void;
  onStopVoice: () => void;
  onToggleDemo: () => void;
  onUpdateSettings: (patch: Partial<UltronSettings>) => void;
  onSaveVoiceId: (profile: VoiceIdProfile | null) => void;
  onClearAllData: () => void;
}

const VOICE_PHRASES = [
  'Hey Ultron, show me today’s plan.',
  'Open Vision mode and explain what you see.',
  'Switch to Sentinel mode and start a five minute timer.',
];

export function SettingsView({
  settings,
  voiceId,
  demoActive,
  isSpeaking,
  isSynthLoading,
  onPreviewVoice,
  onStopVoice,
  onToggleDemo,
  onUpdateSettings,
  onSaveVoiceId,
  onClearAllData,
}: SettingsViewProps) {
  const accentColor = ACCENTS[settings.accent]?.c ?? '#ff2a1f';

  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micNote, setMicNote] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [newLike, setNewLike] = useState('');
  const [newDislike, setNewDislike] = useState('');

  const addLike = () => {
    const val = newLike.trim().slice(0, 140);
    if (!val || settings.ultronLikes.length >= 12) return;
    if (settings.ultronLikes.some((x) => x.toLowerCase() === val.toLowerCase())) {
      setNewLike('');
      return;
    }
    onUpdateSettings({ ultronLikes: [...settings.ultronLikes, val] });
    setNewLike('');
  };

  const addDislike = () => {
    const val = newDislike.trim().slice(0, 140);
    if (!val || settings.ultronDislikes.length >= 12) return;
    if (settings.ultronDislikes.some((x) => x.toLowerCase() === val.toLowerCase())) {
      setNewDislike('');
      return;
    }
    onUpdateSettings({ ultronDislikes: [...settings.ultronDislikes, val] });
    setNewDislike('');
  };

  // Voice ID 3-phrase enrollment state
  const [enrollStep, setEnrollStep] = useState<number | null>(null);
  const [enrollRecording, setEnrollRecording] = useState(false);
  const [enrollEnergy, setEnrollEnergy] = useState<number[]>([]);
  const [enrollNote, setEnrollNote] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopAudio = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    ctxRef.current?.close().catch(() => {});
    streamRef.current = null;
    ctxRef.current = null;
    rafRef.current = null;
    setTestingMic(false);
    setEnrollRecording(false);
    setMicLevel(0);
  };

  const toggleMicTest = async () => {
    if (testingMic) {
      stopAudio();
      return;
    }
    setMicNote(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setTestingMic(true);

      const loop = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setMicLevel(Math.min(100, Math.round((sum / data.length / 80) * 100)));
        rafRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      setMicNote('Microphone access denied or unavailable in this browser.');
    }
  };

  const recordPhraseSample = async () => {
    if (enrollRecording || enrollStep === null) return;
    setEnrollNote(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      setEnrollRecording(true);
      const samples: number[] = [];
      const started = performance.now();

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const norm = sum / data.length / 255;
        samples.push(norm);
        setMicLevel(Math.min(100, Math.round(norm * 320)));

        if (performance.now() - started >= 2400) {
          stopAudio();
          const avg = samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : 0.08;
          const nextEnergies = [...enrollEnergy, avg];
          setEnrollEnergy(nextEnergies);

          if (enrollStep + 1 < VOICE_PHRASES.length) {
            setEnrollStep(enrollStep + 1);
            setEnrollNote(`Sample ${enrollStep + 1} captured. Read phrase ${enrollStep + 2}.`);
          } else {
            const totalAvg = nextEnergies.reduce((a, b) => a + b, 0) / nextEnergies.length;
            const profile: VoiceIdProfile = {
              enrolled: true,
              samples: nextEnergies.length,
              avgEnergy: Number(totalAvg.toFixed(4)),
              threshold: Number(Math.max(0.02, totalAvg * 0.55).toFixed(4)),
              enrolledAt: Date.now(),
            };
            onSaveVoiceId(profile);
            setEnrollStep(null);
            setEnrollEnergy([]);
            setEnrollNote('Voice ID baseline saved locally on this device.');
          }
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      stopAudio();
      setEnrollNote('Microphone access denied. Allow mic permission to enroll Voice ID.');
    }
  };

  useEffect(() => () => stopAudio(), []);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 lg:py-8">
      <div className="pb-4 border-b border-white/[0.08]">
        <h1 className="text-xl font-display font-semibold text-white">Settings</h1>
        <p className="mt-0.5 text-xs text-zinc-400">
          Appearance, core engine, voice calibration, Voice ID, and local privacy
        </p>
      </div>

      <div className="mt-6 space-y-5">
        {/* Appearance & Core Engine (Exact OpenUltron 7 accents + Look + Orb style) */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-white">Appearance & core</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Choose any of the 7 OpenUltron accents and swap between the Neural Orb and Sentinel bust.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleDemo}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.09] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{demoActive ? 'Stop 10-state tour' : 'Preview 10 states'}</span>
            </button>
          </div>

          <div>
            <p className="text-xs text-zinc-400">Accent theme</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(ACCENTS) as AccentKey[]).map((key) => {
                const { label, c } = ACCENTS[key];
                const active = settings.accent === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ accent: key })}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-white/40 bg-white/[0.1] text-white'
                        : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: c }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-zinc-400">Assistant look</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {([
                  { id: 'orb', label: 'Neural orb' },
                  { id: 'humanoid', label: 'Humanoid (Sentinel)' },
                ] as Array<{ id: Look; label: string }>).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={settings.look === item.id}
                    onClick={() => onUpdateSettings({ look: item.id })}
                    className={`min-h-[44px] rounded-xl px-3 text-xs font-medium transition-colors cursor-pointer ${
                      settings.look === item.id
                        ? 'text-white'
                        : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                    style={settings.look === item.id ? { backgroundColor: accentColor } : undefined}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs text-zinc-400">Orb engine</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {([
                  { id: 'neural', label: 'Neural (WebGL2)' },
                  { id: 'classic', label: 'Classic (Filament)' },
                ] as Array<{ id: OrbStyle; label: string }>).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={settings.orbStyle === item.id}
                    onClick={() => onUpdateSettings({ orbStyle: item.id })}
                    className={`min-h-[44px] rounded-xl px-3 text-xs font-medium transition-colors cursor-pointer ${
                      settings.orbStyle === item.id
                        ? 'text-white'
                        : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                    style={settings.orbStyle === item.id ? { backgroundColor: accentColor } : undefined}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Profile & Language */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-4">
          <h2 className="text-sm font-display font-semibold text-white">Profile & language</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="settings-name" className="block text-xs text-zinc-400">
                Display name
              </label>
              <input
                id="settings-name"
                type="text"
                value={settings.userName}
                onChange={(e) => onUpdateSettings({ userName: e.target.value })}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="settings-callme" className="block text-xs text-zinc-400">
                Address me as
              </label>
              <input
                id="settings-callme"
                type="text"
                value={settings.callMe}
                onChange={(e) => onUpdateSettings({ callMe: e.target.value })}
                placeholder="sir / boss / name"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="settings-city" className="block text-xs text-zinc-400">
                Default city
              </label>
              <input
                id="settings-city"
                type="text"
                value={settings.city}
                onChange={(e) => onUpdateSettings({ city: e.target.value })}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3.5 text-sm text-white focus:border-white/35 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-xs text-zinc-400">Reply & voice language</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(['Hinglish', 'English', 'Hindi'] as Language[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onUpdateSettings({ language: lang })}
                  className={`min-h-[44px] rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    settings.language === lang
                      ? 'text-white'
                      : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                  style={settings.language === lang ? { backgroundColor: accentColor } : undefined}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Assistant Behavior & OpenUltron Voice Engine */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-white">Ultron voice & ears</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Metallic comb + 21ms layered doubling + 260 Hz weight + 46 Hz buzz (ported from <span className="font-mono text-zinc-300">ultron_voice.py</span>)
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isSpeaking) onStopVoice();
                else
                  onPreviewVoice(
                    settings.language === 'Hinglish'
                      ? 'Main Ultron hoon. Bataiye sir, aaj kya madad karoon?'
                      : settings.language === 'Hindi'
                      ? 'मैं अल्ट्रॉन हूँ। बताइए सर, आज क्या मदद करूँ?'
                      : 'I am Ultron. How can I help, sir?'
                  );
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              {isSpeaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
              <span>
                {isSynthLoading ? 'Synthesizing…' : isSpeaking ? 'Stop voice' : 'Test Ultron voice'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="settings-voice-engine" className="block text-xs text-zinc-400">
                Voice engine
              </label>
              <select
                id="settings-voice-engine"
                value={settings.voiceEngine}
                onChange={(e) => onUpdateSettings({ voiceEngine: e.target.value as VoiceEngine })}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white focus:border-white/35 focus:outline-none"
              >
                <option value="ultron">Ultron (Natural Neural)</option>
                <option value="browser">Browser speech (Offline)</option>
              </select>
            </div>

            <div>
              <label htmlFor="settings-ultron-voice" className="block text-xs text-zinc-400">
                Base voice
              </label>
              <select
                id="settings-ultron-voice"
                disabled={settings.voiceEngine !== 'ultron'}
                value={settings.ultronVoice}
                onChange={(e) => onUpdateSettings({ ultronVoice: e.target.value as UltronVoiceName })}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white disabled:opacity-50 focus:border-white/35 focus:outline-none"
              >
                <option value="Charon">Charon — Deep Ultron</option>
                <option value="Fenrir">Fenrir — Bold dark</option>
                <option value="Puck">Puck — Crisp</option>
                <option value="Kore">Kore — Balanced</option>
                <option value="Zephyr">Zephyr — Calm</option>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="settings-fx" className="text-zinc-400">Metallic FX</label>
                <span className="font-mono text-zinc-200">
                  {settings.ultronFx === 0 ? 'Clean (Natural)' : settings.ultronFx.toFixed(1)}
                </span>
              </div>
              <input
                id="settings-fx"
                type="range"
                min={0}
                max={2}
                step={0.1}
                disabled={settings.voiceEngine !== 'ultron'}
                value={settings.ultronFx}
                onChange={(e) => onUpdateSettings({ ultronFx: Number(e.target.value) })}
                className="mt-3 w-full accent-white disabled:opacity-40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-mode" className="block text-xs text-zinc-400">
                Response style
              </label>
              <select
                id="settings-mode"
                value={settings.mode}
                onChange={(e) => onUpdateSettings({ mode: e.target.value as AssistantMode })}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white focus:border-white/35 focus:outline-none"
              >
                <option value="balanced">Balanced</option>
                <option value="fast">Fast</option>
                <option value="concise">Concise (Voice first)</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-thinking" className="block text-xs text-zinc-400">
                Reasoning depth
              </label>
              <select
                id="settings-thinking"
                value={settings.thinkingLevel}
                onChange={(e) =>
                  onUpdateSettings({ thinkingLevel: e.target.value as ThinkingLevel })
                }
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#0C0C11] px-3 text-sm text-white focus:border-white/35 focus:outline-none"
              >
                <option value="minimal">Minimal (Fastest)</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High (Deepest)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 pt-1">
            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="settings-rate" className="text-zinc-400">Speech speed</label>
                <span className="font-mono text-zinc-200">{settings.rate.toFixed(2)}×</span>
              </div>
              <input
                id="settings-rate"
                type="range"
                min={0.7}
                max={1.5}
                step={0.05}
                value={settings.rate}
                onChange={(e) => onUpdateSettings({ rate: Number(e.target.value) })}
                className="mt-2 w-full accent-white"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="settings-sens" className="text-zinc-400">Mic sensitivity</label>
                <span className="font-mono text-zinc-200">{settings.sensitivity}/5</span>
              </div>
              <input
                id="settings-sens"
                type="range"
                min={1}
                max={5}
                step={1}
                value={settings.sensitivity}
                onChange={(e) => onUpdateSettings({ sensitivity: Number(e.target.value) })}
                className="mt-2 w-full accent-white"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="settings-pause" className="text-zinc-400">Pause window</label>
                <span className="font-mono text-zinc-200">{settings.pauseMs}ms</span>
              </div>
              <input
                id="settings-pause"
                type="range"
                min={800}
                max={2500}
                step={100}
                value={settings.pauseMs}
                onChange={(e) => onUpdateSettings({ pauseMs: Number(e.target.value) })}
                className="mt-2 w-full accent-white"
              />
            </div>
          </div>

          <div className="divide-y divide-white/[0.07]">
            <ToggleRow
              label="Auto-speak replies"
              description="Read assistant answers aloud automatically using Ultron voice or browser fallback."
              checked={settings.autoSpeak}
              accentColor={accentColor}
              onChange={(autoSpeak) => onUpdateSettings({ autoSpeak })}
            />
            <ToggleRow
              label="Auto-extract facts (LocalFactStore)"
              description="Automatically learn durable facts & preferences from voice/chat into memory_facts.jsonl format as unverified auto facts."
              checked={settings.autoExtractMemory}
              accentColor={accentColor}
              onChange={(autoExtractMemory) => onUpdateSettings({ autoExtractMemory })}
            />
            <ToggleRow
              label="Allow barge-in interrupt"
              description="Stop speaking immediately when you say a stop word or tap the core."
              checked={settings.bargeIn}
              accentColor={accentColor}
              onChange={(bargeIn) => onUpdateSettings({ bargeIn })}
            />
            <ToggleRow
              label={`Wake word mode (“${settings.wakeWord}”)`}
              description="Listen continuously while the app is open and respond to your wake word."
              checked={settings.handsFreeWake}
              accentColor={accentColor}
              onChange={(handsFreeWake) => onUpdateSettings({ handsFreeWake })}
            />
            <ToggleRow
              label="Web search grounding"
              description="Attempts live search when enabled; falls back cleanly if search quota is reached."
              checked={settings.webSearch}
              accentColor={accentColor}
              onChange={(webSearch) => onUpdateSettings({ webSearch })}
            />
          </div>
        </section>

        {/* Voice ID 3-Phrase Enrollment + Mic Meter */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-white">Voice ID & microphone</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Calibrate a 3-phrase local voice energy baseline so OpenUltron tunes to your voice level.
              </p>
            </div>
            <button
              type="button"
              onClick={toggleMicTest}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-medium text-zinc-100 hover:bg-white/[0.08] cursor-pointer"
            >
              <Mic className="h-4 w-4" />
              <span>{testingMic ? 'Stop test' : 'Test mic'}</span>
            </button>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{ width: `${micLevel}%`, backgroundColor: accentColor }}
            />
          </div>
          {micNote && <p className="text-xs text-rose-300">{micNote}</p>}

          <div className="border-t border-white/[0.07] pt-4">
            {voiceId?.enrolled && enrollStep === null ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-white">Voice ID calibrated</p>
                    <p className="text-xs text-zinc-400 font-mono">
                      {voiceId.samples} phrases · threshold {voiceId.threshold}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEnrollEnergy([]);
                      setEnrollStep(0);
                      setEnrollNote(null);
                    }}
                    className="min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Re-enroll
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveVoiceId(null)}
                    className="min-h-[42px] rounded-xl border border-white/12 px-3.5 text-xs text-zinc-400 hover:text-rose-300 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : enrollStep !== null ? (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0C0C11] p-4">
                <p className="text-xs font-mono text-zinc-400">
                  Phrase {enrollStep + 1} of {VOICE_PHRASES.length}
                </p>
                <p className="text-sm font-medium text-white">“{VOICE_PHRASES[enrollStep]}”</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={enrollRecording}
                    onClick={() => void recordPhraseSample()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
                    style={{ backgroundColor: accentColor }}
                  >
                    {enrollRecording ? <Check className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    <span>{enrollRecording ? 'Listening (2.4s)…' : 'Record phrase'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudio();
                      setEnrollStep(null);
                      setEnrollEnergy([]);
                    }}
                    className="min-h-[44px] rounded-xl border border-white/12 px-4 text-xs text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEnrollEnergy([]);
                  setEnrollStep(0);
                  setEnrollNote(null);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: accentColor }}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Enroll Voice ID (3 phrases)</span>
              </button>
            )}
            {enrollNote && <p className="mt-2 text-xs text-zinc-300">{enrollNote}</p>}
          </div>
        </section>

        {/* Ultron Personality & Pasand / Na-Pasand */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-white">
                Ultron personality & Pasand / Na-Pasand
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Choose Ultron’s tone, hear a signature line, or edit its personal likes and dislikes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onPreviewVoice(pickSignatureDialogue(settings.language))}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.08] cursor-pointer"
            >
              <Volume2 className="h-4 w-4" style={{ color: accentColor }} />
              <span>Speak signature dialogue</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(['classic', 'tactical', 'witty'] as PersonaMode[]).map((modeKey) => {
              const meta = PERSONA_META[modeKey];
              const active = settings.personaMode === modeKey;
              return (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => onUpdateSettings({ personaMode: modeKey })}
                  className={`min-h-[68px] rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-white/25 bg-white/[0.08]'
                      : 'border-white/[0.08] bg-[#0C0C11] hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{meta.label}</span>
                    {active && (
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: accentColor }}
                      />
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-zinc-400">{meta.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 border-t border-white/[0.07] pt-4">
            {/* Likes (Pasand) */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <ThumbsUp className="h-3.5 w-3.5" />
                <span>Likes (Pasand) · {settings.ultronLikes.length}/12</span>
              </div>
              <div className="space-y-1.5">
                {settings.ultronLikes.map((item, idx) => (
                  <div
                    key={`like_${idx}_${item}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0C0C11] px-3 py-2 text-xs text-zinc-200"
                  >
                    <span className="min-w-0 break-words">{item}</span>
                    <button
                      type="button"
                      aria-label={`Remove like ${item}`}
                      onClick={() =>
                        onUpdateSettings({
                          ultronLikes: settings.ultronLikes.filter((_, i) => i !== idx),
                        })
                      }
                      className="shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newLike}
                  onChange={(e) => setNewLike(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addLike();
                    }
                  }}
                  maxLength={140}
                  placeholder="Add something Ultron likes…"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0C0C11] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addLike}
                  disabled={!newLike.trim() || settings.ultronLikes.length >= 12}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                  style={{ backgroundColor: accentColor }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Dislikes (Na-Pasand) */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
                <ThumbsDown className="h-3.5 w-3.5" />
                <span>Dislikes (Na-Pasand) · {settings.ultronDislikes.length}/12</span>
              </div>
              <div className="space-y-1.5">
                {settings.ultronDislikes.map((item, idx) => (
                  <div
                    key={`dislike_${idx}_${item}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0C0C11] px-3 py-2 text-xs text-zinc-200"
                  >
                    <span className="min-w-0 break-words">{item}</span>
                    <button
                      type="button"
                      aria-label={`Remove dislike ${item}`}
                      onClick={() =>
                        onUpdateSettings({
                          ultronDislikes: settings.ultronDislikes.filter((_, i) => i !== idx),
                        })
                      }
                      className="shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newDislike}
                  onChange={(e) => setNewDislike(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDislike();
                    }
                  }}
                  maxLength={140}
                  placeholder="Add something Ultron dislikes…"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0C0C11] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addDislike}
                  disabled={!newDislike.trim() || settings.ultronDislikes.length >= 12}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                  style={{ backgroundColor: accentColor }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-white/[0.07] pt-3">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  personaMode: 'classic',
                  ultronLikes: [...DEFAULT_ULTRON_LIKES],
                  ultronDislikes: [...DEFAULT_ULTRON_DISLIKES],
                })
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset defaults</span>
            </button>
          </div>
        </section>

        {/* Install & Privacy */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#111117] p-5 space-y-4">
          <h2 className="text-sm font-display font-semibold text-white">Install & local data</h2>
          <p className="text-xs text-zinc-400">
            Conversations, reminders, agents, documents, logs, and Voice ID stay stored locally on this device.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <PWAInstallButton />

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm font-medium text-zinc-200 hover:bg-rose-500/15 hover:text-rose-200 hover:border-rose-500/30 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Clear local data</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAllData();
                    setConfirmClear(false);
                  }}
                  className="min-h-[44px] rounded-xl bg-rose-600 px-4 text-sm font-medium text-white hover:bg-rose-500 cursor-pointer"
                >
                  Confirm wipe
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[44px] rounded-xl border border-white/12 px-4 text-sm text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  accentColor: string;
  onChange: (next: boolean) => void;
}

function ToggleRow({ label, description, checked, accentColor, onChange }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-zinc-100">{label}</p>
        <p className="mt-0.5 text-xs text-zinc-400">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer"
        style={{ backgroundColor: checked ? accentColor : 'rgba(255,255,255,0.16)' }}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
