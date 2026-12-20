import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { applyUltronFxToWav, cleanTextForSpeech, isHindiText } from './src/utils/ultronVoiceFx.ts';
import {
  DEFAULT_ULTRON_DISLIKES,
  DEFAULT_ULTRON_LIKES,
  PERSONA_META,
} from './src/lib/ultronPersona.ts';
import {
  applyTransform,
  evaluateCondition,
  executionStages,
  getPredecessors,
  validateWorkflow,
  type WorkflowDefinition,
  type WorkflowNode,
  type WorkflowStepResult,
} from './src/lib/workflowEngine.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '10mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client required for gemini-3.8-flash-lite-tts
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const ALLOWED_ULTRON_VOICES = new Set(['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr']);
const ttsCache = new Map<string, Buffer>();

const PRIMARY_MODEL = 'gemini-helium';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
let searchQuotaBlockedUntil = 0;

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_MODES = new Set(['balanced', 'fast', 'concise']);
const ALLOWED_LANGUAGES = new Set(['English', 'Hinglish', 'Hindi']);
const ALLOWED_THINKING = new Set(['minimal', 'low', 'medium', 'high']);
const ALLOWED_PERSONAS = new Set<'classic' | 'tactical' | 'witty'>(['classic', 'tactical', 'witty']);

interface HistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface PendingAction {
  id: string;
  tool: 'create_reminder' | 'save_memory' | 'start_timer' | 'open_quick_tool';
  title: string;
  summary: string;
  args: Record<string, string | number>;
}

interface SourceCitation {
  url: string;
  title?: string;
}

const ULTRON_TOOLS = [
  {
    type: 'function' as const,
    name: 'create_reminder',
    description: 'Propose adding a new reminder to the user device list. Requires user approval before saving.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short action title for the reminder.' },
        dueLabel: { type: 'string', description: 'Human-readable time/date label such as "Today 7:00 PM" or "Tomorrow 8:00 AM".' },
        priority: { type: 'string', description: 'One of low, normal, high.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_memory',
    description: 'Propose storing a personal preference or fact into the local Memory Vault. Requires user approval.',
    parameters: {
      type: 'object',
      properties: {
        note: { type: 'string', description: 'Concise fact or preference to remember.' },
        category: { type: 'string', description: 'One of preference, fact, work, personal.' },
      },
      required: ['note'],
    },
  },
  {
    type: 'function' as const,
    name: 'start_timer',
    description: 'Propose starting a countdown timer on the mobile device.',
    parameters: {
      type: 'object',
      properties: {
        seconds: { type: 'integer', description: 'Duration in seconds (between 5 and 36000).' },
        label: { type: 'string', description: 'Optional label for the timer.' },
      },
      required: ['seconds'],
    },
  },
  {
    type: 'function' as const,
    name: 'open_quick_tool',
    description: 'Propose switching the mobile app to a specific view such as vision, brief, reminders, memory, or settings.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'One of vision, brief, reminders, memory, settings.' },
      },
      required: ['target'],
    },
  },
];

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function buildSystemInstruction(params: {
  language: string;
  mode: string;
  voiceChat?: boolean;
  personaMode?: 'classic' | 'tactical' | 'witty';
  ultronLikes?: string[];
  ultronDislikes?: string[];
  userName: string;
  callMe: string;
  memories: Array<string | { text: string; trust?: string; category?: string }>;
  reminders: string[];
  docs: Array<{ name: string; text: string }>;
}): string {
  const {
    language,
    mode,
    voiceChat,
    personaMode,
    ultronLikes,
    ultronDislikes,
    userName,
    callMe,
    memories,
    reminders,
    docs,
  } = params;
  const langRule =
    language === 'Hinglish'
      ? 'Respond primarily in natural Hinglish (Hindi written in Roman script mixed with clean English), matching how Indian mobile users chat and speak.'
      : language === 'Hindi'
      ? 'Respond in clear, natural Hindi (Devanagari script) unless technical terms are clearer in English.'
      : 'Respond in clear, direct, natural English.';

  const modeRule = voiceChat
    ? 'LIVE VOICE-TO-VOICE MODE: Reply naturally as spoken conversation in 1 to 2 crisp sentences (max ~40 words unless asked for detail). Avoid markdown symbols, bullet lists, asterisks, URLs, or code blocks so your voice sounds natural and fast.'
    : mode === 'concise'
    ? 'Keep answers ultra-brief (1-3 short sentences max), ideal for quick voice readout on mobile.'
    : mode === 'fast'
    ? 'Keep answers crisp and scannable with short paragraphs.'
    : 'Give clear, helpful, well-structured answers suitable for a mobile screen.';

  const selectedPersona =
    personaMode && PERSONA_META[personaMode] ? PERSONA_META[personaMode] : PERSONA_META.classic;
  const likesList = ultronLikes && ultronLikes.length > 0 ? ultronLikes : DEFAULT_ULTRON_LIKES;
  const dislikesList =
    ultronDislikes && ultronDislikes.length > 0 ? ultronDislikes : DEFAULT_ULTRON_DISLIKES;

  const tastesBlock = [
    '\nYour own personal preferences ("Pasand"):',
    ...likesList.map((item) => `- ${item}`),
    'Your own personal dislikes ("Na-Pasand"):',
    ...dislikesList.map((item) => `- ${item}`),
    'Reflect these naturally when asked about yourself, your tastes, or in light banter — never force them into unrelated factual queries.',
  ].join('\n');

  const memoryLines = memories
    .map((m) => {
      if (typeof m === 'string') return `- ${m}`;
      const trustTag = m.trust === 'trusted' ? '[trusted]' : m.trust === 'reviewed' ? '[reviewed]' : '[auto]';
      return `- ${trustTag} ${m.text}`;
    })
    .filter(Boolean);

  const memoryBlock =
    memoryLines.length > 0
      ? `\nLocalFactStore (memory_facts.jsonl) entries — prefer [trusted] facts over [auto]:\n${memoryLines.join('\n')}`
      : '';

  const reminderBlock =
    reminders.length > 0
      ? `\nActive user reminders:\n${reminders.map((r) => `- ${r}`).join('\n')}`
      : '';

  const docsBlock =
    docs.length > 0
      ? `\nIndexed local documents provided by the user:\n${docs
          .map((d) => `--- ${d.name} ---\n${d.text.slice(0, 1200)}`)
          .join('\n')}`
      : '';

  return [
    `You are OpenUltron, a local-first personal voice AI assistant running on ${userName || 'the user'}'s device. Address them respectfully as "${callMe || 'sir'}" when natural.`,
    selectedPersona.promptRule,
    'Stay grounded and protective of user privacy. Do not invent fake hardware control or pretend to access private OS files.',
    langRule,
    modeRule,
    'When the user asks to set a reminder, remember a fact, start a timer, or open Vision/Brief/Reminders/Memory/Settings, call the matching tool so the user can review and approve it.',
    'Do not use markdown tables. Prefer clean plain prose or short bullet lists.',
    tastesBlock,
    memoryBlock,
    reminderBlock,
    docsBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

function extractCitations(steps: unknown): SourceCitation[] {
  const sources: SourceCitation[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(steps)) return sources;

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as { type?: string; content?: Array<{ type?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }> };
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string' && !seen.has(ann.url)) {
              if (ann.url.startsWith('https://') || ann.url.startsWith('http://')) {
                seen.add(ann.url);
                sources.push({ url: ann.url, title: typeof ann.title === 'string' ? ann.title : undefined });
              }
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 6);
}

function extractPendingActions(steps: unknown): PendingAction[] {
  const actions: PendingAction[] = [];
  if (!Array.isArray(steps)) return actions;

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const call = step as { type?: string; id?: string; name?: string; arguments?: Record<string, unknown> };
    if (call.type !== 'function_call' || typeof call.name !== 'string') continue;

    const rawArgs = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
    const id = typeof call.id === 'string' && call.id ? call.id : `act_${Date.now()}_${actions.length}`;

    if (call.name === 'create_reminder') {
      const title = sanitizeString(rawArgs.title, 140);
      if (!title) continue;
      const dueLabel = sanitizeString(rawArgs.dueLabel, 60) || 'Anytime';
      const priority = ['low', 'normal', 'high'].includes(String(rawArgs.priority)) ? String(rawArgs.priority) : 'normal';
      actions.push({
        id,
        tool: 'create_reminder',
        title: 'Add reminder',
        summary: `${title} · ${dueLabel}`,
        args: { title, dueLabel, priority },
      });
    } else if (call.name === 'save_memory') {
      const note = sanitizeString(rawArgs.note, 260);
      if (!note) continue;
      const category = ['preference', 'fact', 'work', 'personal'].includes(String(rawArgs.category))
        ? String(rawArgs.category)
        : 'fact';
      actions.push({
        id,
        tool: 'save_memory',
        title: 'Save to Memory Vault',
        summary: `${note} (${category})`,
        args: { note, category },
      });
    } else if (call.name === 'start_timer') {
      const secsRaw = Number(rawArgs.seconds);
      const seconds = Number.isFinite(secsRaw) ? Math.min(36000, Math.max(5, Math.round(secsRaw))) : 60;
      const label = sanitizeString(rawArgs.label, 60) || 'Voice timer';
      actions.push({
        id,
        tool: 'start_timer',
        title: 'Start countdown timer',
        summary: `${label} · ${seconds >= 60 ? `${Math.round(seconds / 60)} min` : `${seconds}s`}`,
        args: { seconds, label },
      });
    } else if (call.name === 'open_quick_tool') {
      const target = String(rawArgs.target || '');
      if (!['vision', 'brief', 'reminders', 'memory', 'settings'].includes(target)) continue;
      actions.push({
        id,
        tool: 'open_quick_tool',
        title: `Open ${target}`,
        summary: `Switch to the ${target} view`,
        args: { target },
      });
    }
  }
  return actions;
}

function extractErrorDetails(err: unknown): { status: number; message: string; code: string } {
  const obj = err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
  const status =
    typeof obj.statusCode === 'number'
      ? obj.statusCode
      : typeof obj.status === 'number'
      ? obj.status
      : 500;
  const rawMsg = err instanceof Error ? err.message : String(err);
  const dataObj =
    obj['data$'] && typeof obj['data$'] === 'object'
      ? ((obj['data$'] as Record<string, unknown>).error as Record<string, unknown> | undefined)
      : undefined;
  const code =
    typeof dataObj?.code === 'string'
      ? dataObj.code
      : typeof obj.code === 'string'
      ? obj.code
      : '';
  const detailMsg = typeof dataObj?.message === 'string' ? dataObj.message : rawMsg;
  return { status, message: detailMsg, code };
}

function isQuotaError(err: unknown): boolean {
  const { status, message, code } = extractErrorDetails(err);
  const lower = `${message} ${code}`.toLowerCase();
  return (
    status === 429 ||
    lower.includes('too_many_requests') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota')
  );
}

function isRetryableError(err: unknown): boolean {
  const { status } = extractErrorDetails(err);
  return isQuotaError(err) || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        const err = new Error('Search grounding timed out');
        (err as unknown as { statusCode: number }).statusCode = 429;
        reject(err);
      }, ms);
    }),
  ]);
}

function clampFallbackThinking(level: string): 'minimal' | 'low' {
  return level === 'minimal' ? 'minimal' : 'low';
}

async function runInteractionWithFallback(
  params: Omit<Parameters<typeof ai.interactions.create>[0], 'model'> & {
    generation_config?: { thinking_level?: 'minimal' | 'low' | 'medium' | 'high' };
  },
  routeName: string
) {
  const desiredThinking = params.generation_config?.thinking_level ?? 'low';

  try {
    const interaction = await ai.interactions.create({
      ...params,
      model: PRIMARY_MODEL,
      stream: false,
    });
    return { interaction, modelUsed: PRIMARY_MODEL };
  } catch (primaryErr) {
    if (!isRetryableError(primaryErr)) throw primaryErr;
    const { status, code } = extractErrorDetails(primaryErr);
    console.warn(
      `[${routeName}] ${PRIMARY_MODEL} hit status=${status} code=${code || 'quota'}; falling back to ${FALLBACK_MODEL}`
    );
  }

  // First fallback attempt on high-throughput Flash Lite
  try {
    const interaction = await ai.interactions.create({
      ...params,
      model: FALLBACK_MODEL,
      generation_config: { thinking_level: clampFallbackThinking(desiredThinking) },
      stream: false,
    });
    return { interaction, modelUsed: FALLBACK_MODEL };
  } catch (fallbackErr) {
    if (!isRetryableError(fallbackErr)) throw fallbackErr;
    await sleep(800);
  }

  // Final short backoff retry on Flash Lite
  const interaction = await ai.interactions.create({
    ...params,
    model: FALLBACK_MODEL,
    generation_config: { thinking_level: 'minimal' },
    stream: false,
  });
  return { interaction, modelUsed: FALLBACK_MODEL };
}

function logRouteError(route: string, err: unknown): void {
  const { status, code, message } = extractErrorDetails(err);
  console.error(`[${route}] status=${status} code=${code || 'unknown'} msg=${message.slice(0, 240)}`);
}

function mapGeminiError(err: unknown): { status: number; message: string; code: string } {
  const { status, message, code } = extractErrorDetails(err);
  const lower = `${message} ${code}`.toLowerCase();
  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      code: 'MISSING_KEY',
      message: 'AI service key is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return {
      status: 403,
      code: 'AUTH_ERROR',
      message: 'The configured API key was rejected. Please verify it in Settings > Secrets.',
    };
  }
  if (isQuotaError(err)) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: 'API quota is temporarily full across both models. Wait a few seconds and retry — instant local commands still work at 0ms.',
    };
  }
  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: 'Could not reach the assistant service. Please try again in a moment.',
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.post('/api/ultron/chat', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'AI service key is not configured yet. Please check Settings > Secrets.',
        code: 'MISSING_KEY',
      });
    }

    const body = req.body ?? {};
    const message = sanitizeString(body.message, 4000);
    if (!message) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const settings = body.settings && typeof body.settings === 'object' ? body.settings : {};
    const language = ALLOWED_LANGUAGES.has(settings.language) ? String(settings.language) : 'Hinglish';
    const mode = ALLOWED_MODES.has(settings.mode) ? String(settings.mode) : 'balanced';
    const voiceChat = Boolean(body.voiceChat);
    const thinkingLevel = voiceChat
      ? 'minimal'
      : ALLOWED_THINKING.has(settings.thinkingLevel)
      ? (settings.thinkingLevel as 'minimal' | 'low' | 'medium' | 'high')
      : mode === 'fast'
      ? 'minimal'
      : mode === 'concise'
      ? 'low'
      : 'medium';
    const webSearch = Boolean(settings.webSearch);
    const personaMode: 'classic' | 'tactical' | 'witty' = ALLOWED_PERSONAS.has(settings.personaMode)
      ? (settings.personaMode as 'classic' | 'tactical' | 'witty')
      : 'classic';
    const ultronLikes = Array.isArray(settings.ultronLikes)
      ? settings.ultronLikes
          .map((item: unknown) => sanitizeString(item, 140))
          .filter(Boolean)
          .slice(0, 12)
      : [];
    const ultronDislikes = Array.isArray(settings.ultronDislikes)
      ? settings.ultronDislikes
          .map((item: unknown) => sanitizeString(item, 140))
          .filter(Boolean)
          .slice(0, 12)
      : [];
    const userName = sanitizeString(settings.userName, 60);
    const callMe = sanitizeString(settings.callMe, 40) || 'sir';
    const startedAt = Date.now();

    const memories = Array.isArray(body.memories)
      ? body.memories
          .map((m: unknown) => {
            if (typeof m === 'string') return sanitizeString(m, 220);
            if (m && typeof m === 'object') {
              const obj = m as Record<string, unknown>;
              const text = sanitizeString(obj.text ?? obj.note, 220);
              if (!text) return '';
              const trust = ['auto', 'reviewed', 'trusted'].includes(String(obj.trust)) ? String(obj.trust) : 'trusted';
              const category = ['preference', 'fact', 'work', 'personal'].includes(String(obj.category))
                ? String(obj.category)
                : 'fact';
              return { text, trust, category };
            }
            return '';
          })
          .filter(Boolean)
          .slice(0, 20)
      : [];
    const reminders = Array.isArray(body.reminders)
      ? body.reminders.map((r: unknown) => sanitizeString(r, 160)).filter(Boolean).slice(0, 15)
      : [];
    const docs = Array.isArray(body.docs)
      ? body.docs
          .filter((d: unknown): d is { name: string; text: string } => Boolean(d && typeof d === 'object'))
          .slice(0, 4)
          .map((d: { name: unknown; text: unknown }) => ({
            name: sanitizeString(d.name, 80) || 'Document',
            text: sanitizeString(d.text, 1200),
          }))
          .filter((d: { name: string; text: string }) => Boolean(d.text))
      : [];

    const history: HistoryItem[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (h: unknown): h is HistoryItem =>
              Boolean(h) &&
              typeof h === 'object' &&
              ((h as HistoryItem).role === 'user' || (h as HistoryItem).role === 'assistant') &&
              typeof (h as HistoryItem).text === 'string'
          )
          .slice(-10)
          .map((h: HistoryItem) => ({ role: h.role, text: h.text.slice(0, 1500) }))
      : [];

    const systemInstruction = buildSystemInstruction({
      language,
      mode,
      voiceChat,
      personaMode,
      ultronLikes,
      ultronDislikes,
      userName,
      callMe,
      memories,
      reminders,
      docs,
    });

    const inputSteps = [
      ...history.map((item) =>
        item.role === 'user'
          ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: item.text }] }
          : { type: 'model_output' as const, content: [{ type: 'text' as const, text: item.text }] }
      ),
      { type: 'user_input' as const, content: [{ type: 'text' as const, text: message }] },
    ];

    let interaction;
    let searchFallbackUsed = false;
    let modelUsed = PRIMARY_MODEL;
    const canTrySearch = webSearch && Date.now() >= searchQuotaBlockedUntil;

    if (canTrySearch) {
      try {
        interaction = await withTimeout(
          ai.interactions.create({
            model: PRIMARY_MODEL,
            input: inputSteps,
            system_instruction: systemInstruction,
            tools: [{ type: 'google_search' as const }, ...ULTRON_TOOLS],
            generation_config: { thinking_level: thinkingLevel },
            store: false,
          }),
          6000
        );
      } catch (searchErr) {
        if (!isQuotaError(searchErr)) throw searchErr;
        searchQuotaBlockedUntil = Date.now() + 15 * 60_000;
        searchFallbackUsed = true;
        const result = await runInteractionWithFallback(
          {
            input: inputSteps,
            system_instruction:
              `${systemInstruction}\nNote: Live web search is temporarily unavailable on this key, so answer directly from general knowledge and be transparent if the user asks for real-time news or weather.`,
            tools: ULTRON_TOOLS,
            generation_config: { thinking_level: thinkingLevel },
            store: false,
          },
          '/api/ultron/chat'
        );
        interaction = result.interaction;
        modelUsed = result.modelUsed;
      }
    } else {
      if (webSearch) searchFallbackUsed = true;
      const result = await runInteractionWithFallback(
        {
          input: inputSteps,
          system_instruction: webSearch
            ? `${systemInstruction}\nNote: Live web search is temporarily paused on this key, so answer directly from general knowledge and be transparent about real-time news/weather.`
            : systemInstruction,
          tools: ULTRON_TOOLS,
          generation_config: { thinking_level: thinkingLevel },
          store: false,
        },
        '/api/ultron/chat'
      );
      interaction = result.interaction;
      modelUsed = result.modelUsed;
    }

    const pendingActions = extractPendingActions(interaction.steps);
    const sources = extractCitations(interaction.steps);
    let reply = interaction.output_text?.trim() ?? '';

    if (!reply && pendingActions.length > 0) {
      reply =
        language === 'Hinglish'
          ? `Maine ${pendingActions.length === 1 ? 'yeh action' : 'yeh actions'} prepare kar diya hai. Neeche review karke Approve ya Reject karo.`
          : language === 'Hindi'
          ? `मैंने यह कार्य तैयार कर दिया है। कृपया नीचे देखकर स्वीकृति दें या रद्द करें।`
          : `I prepared ${pendingActions.length === 1 ? 'this action' : 'these actions'} for you. Please review and approve or reject below.`;
    } else if (!reply) {
      reply =
        language === 'Hinglish'
          ? 'Samajh gaya. Kya main aur kuch help kar sakta hoon?'
          : 'Got it. How else can I help?';
    }

    return res.json({
      reply,
      pendingActions,
      sources,
      searchFallbackUsed,
      modelUsed,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    logRouteError('/api/ultron/chat', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

app.post('/api/ultron/vision', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'AI service key is not configured yet. Please check Settings > Secrets.',
        code: 'MISSING_KEY',
      });
    }

    const body = req.body ?? {};
    const imageBase64 = sanitizeString(body.imageBase64, 7_000_000);
    const mimeType = sanitizeString(body.mimeType, 40);
    const prompt = sanitizeString(body.prompt, 1200) || 'Describe what is visible in this photo clearly and concisely.';
    const language = ALLOWED_LANGUAGES.has(body.language) ? String(body.language) : 'Hinglish';

    if (!imageBase64 || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Please provide a valid JPEG, PNG, or WebP image frame.' });
    }

    const langHint =
      language === 'Hinglish'
        ? 'Reply in natural Hinglish (Roman Hindi + English).'
        : language === 'Hindi'
        ? 'Reply in clear Hindi.'
        : 'Reply in clear, concise English.';

    const { interaction, modelUsed } = await runInteractionWithFallback(
      {
        input: [
          { type: 'image', mime_type: mimeType, data: imageBase64 },
          { type: 'text', text: prompt },
        ],
        system_instruction: `You are OpenUltron Mobile Vision analyzing a single frame captured on the user's phone. No video is stored or streamed. Be direct, practical, and accurate. ${langHint}`,
        generation_config: { thinking_level: 'low' },
        store: false,
      },
      '/api/ultron/vision'
    );

    const reply = interaction.output_text?.trim() || 'Could not extract details from this image frame.';
    return res.json({ reply, modelUsed });
  } catch (err) {
    logRouteError('/api/ultron/vision', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

app.post('/api/ultron/brief', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'AI service key is not configured yet. Please check Settings > Secrets.',
        code: 'MISSING_KEY',
      });
    }

    const body = req.body ?? {};
    const city = sanitizeString(body.city, 80) || 'New Delhi';
    const language = ALLOWED_LANGUAGES.has(body.language) ? String(body.language) : 'Hinglish';
    const reminders = Array.isArray(body.reminders)
      ? body.reminders.map((r: unknown) => sanitizeString(r, 140)).filter(Boolean).slice(0, 10)
      : [];
    const todayStr = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    const langHint =
      language === 'Hinglish'
        ? 'Write in crisp, friendly Hinglish.'
        : language === 'Hindi'
        ? 'Write in crisp, natural Hindi.'
        : 'Write in crisp, direct English.';

    const prompt = [
      `Create a short mobile Morning Brief for ${todayStr} in ${city}.`,
      'Include: (1) current weather outlook for the city, (2) 3 brief top tech/world headlines, and (3) a focused plan incorporating the user reminders below.',
      reminders.length > 0 ? `User reminders: ${reminders.join('; ')}` : 'User has no pending reminders.',
      'Keep the entire brief under 160 words so it reads comfortably on a phone screen.',
    ].join('\n');

    let interaction;
    let liveSearchUsed = false;
    let modelUsed = PRIMARY_MODEL;

    const offlinePrompt = [
      `Create a concise mobile Daily Focus Brief for ${todayStr} in ${city}.`,
      reminders.length > 0 ? `User reminders: ${reminders.join('; ')}` : 'User has no pending reminders.',
      'Do NOT invent live weather temperatures or breaking news headlines (live web search is unavailable right now).',
      'Instead, include: (1) a realistic prioritized focus plan based on the reminders, (2) a short productivity cue, and (3) a one-line reminder to check live weather/news when web search quota is active.',
      'Keep the entire brief under 140 words.',
    ].join('\n');

    if (Date.now() >= searchQuotaBlockedUntil) {
      try {
        interaction = await withTimeout(
          ai.interactions.create({
            model: PRIMARY_MODEL,
            input: prompt,
            system_instruction: `You are OpenUltron Mobile preparing a concise morning briefing. ${langHint}`,
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_level: 'low' },
            store: false,
          }),
          6000
        );
        liveSearchUsed = true;
      } catch (searchErr) {
        if (!isQuotaError(searchErr)) throw searchErr;
        searchQuotaBlockedUntil = Date.now() + 15 * 60_000;
        const result = await runInteractionWithFallback(
          {
            input: offlinePrompt,
            system_instruction: `You are OpenUltron Mobile preparing a concise daily focus briefing. ${langHint}`,
            generation_config: { thinking_level: 'low' },
            store: false,
          },
          '/api/ultron/brief'
        );
        interaction = result.interaction;
        modelUsed = result.modelUsed;
      }
    } else {
      const result = await runInteractionWithFallback(
        {
          input: offlinePrompt,
          system_instruction: `You are OpenUltron Mobile preparing a concise daily focus briefing. ${langHint}`,
          generation_config: { thinking_level: 'low' },
          store: false,
        },
        '/api/ultron/brief'
      );
      interaction = result.interaction;
      modelUsed = result.modelUsed;
    }

    const sources = extractCitations(interaction.steps);
    return res.json({
      brief: interaction.output_text?.trim() || 'Morning brief unavailable right now.',
      sources,
      liveSearchUsed,
      modelUsed,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    logRouteError('/api/ultron/brief', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

app.post('/api/ultron/pilot', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'AI service key is not configured yet. Please check Settings > Secrets.',
        code: 'MISSING_KEY',
      });
    }

    const body = req.body ?? {};
    const goal = sanitizeString(body.goal, 800);
    const language = ALLOWED_LANGUAGES.has(body.language) ? String(body.language) : 'Hinglish';
    if (!goal) {
      return res.status(400).json({ error: 'Please enter a goal for Pilot mode.' });
    }

    const langHint =
      language === 'Hinglish'
        ? 'Write titles and details in natural Hinglish.'
        : language === 'Hindi'
        ? 'Write titles and details in clear Hindi.'
        : 'Write titles and details in crisp English.';

    const startedAt = Date.now();
    const { interaction, modelUsed } = await runInteractionWithFallback(
      {
        input: `Break this goal into 3 to 5 sequential approval-gated actions that OpenUltron Mobile can run.\nGoal: ${goal}`,
        system_instruction: `You are OpenUltron Pilot Mode planner. Output ONLY valid JSON array matching the schema. Allowed kinds: "reminder" (adds a reminder, provide title + dueLabel), "memory" (saves a note to Memory Vault, provide note + category), "timer" (starts countdown timer, provide seconds + label), "brief" (switches to Morning Brief), "note" (informational step the user approves). ${langHint}`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                detail: { type: 'string' },
                kind: { type: 'string', description: 'One of reminder, memory, timer, brief, note' },
                dueLabel: { type: 'string' },
                seconds: { type: 'integer' },
                category: { type: 'string' },
              },
              required: ['title', 'detail', 'kind'],
            },
          },
        },
        store: false,
      },
      '/api/ultron/pilot'
    );

    const rawJson = interaction.output_text?.trim() || '[]';
    let parsed: Array<Record<string, unknown>> = [];
    try {
      const candidate = JSON.parse(rawJson);
      if (Array.isArray(candidate)) parsed = candidate;
    } catch {
      parsed = [];
    }

    const validKinds = new Set(['reminder', 'memory', 'timer', 'brief', 'note']);
    const steps = parsed.slice(0, 6).map((item, idx) => {
      const kind = validKinds.has(String(item.kind)) ? String(item.kind) : 'note';
      const title = sanitizeString(item.title, 120) || `Step ${idx + 1}`;
      const detail = sanitizeString(item.detail, 220) || title;
      const payload: Record<string, string | number> = {};
      if (kind === 'reminder') {
        payload.title = title;
        payload.dueLabel = sanitizeString(item.dueLabel, 60) || 'Today';
      } else if (kind === 'memory') {
        payload.note = detail;
        payload.category = ['preference', 'fact', 'work', 'personal'].includes(String(item.category))
          ? String(item.category)
          : 'fact';
      } else if (kind === 'timer') {
        const secs = Number(item.seconds);
        payload.seconds = Number.isFinite(secs) ? Math.max(15, Math.min(36000, Math.round(secs))) : 300;
        payload.label = title;
      }
      return {
        id: `pilot_${Date.now()}_${idx}`,
        title,
        detail,
        kind,
        status: 'pending',
        payload,
      };
    });

    return res.json({
      goal,
      steps,
      modelUsed,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    logRouteError('/api/ultron/pilot', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

// OpenUltron DAG Workflow Engine endpoint (ports src/ultron/workflow/engine.py)
app.post('/api/ultron/workflow', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server.',
        code: 'MISSING_KEY',
      });
    }

    const body = req.body ?? {};
    const rawWorkflow = body.workflow as WorkflowDefinition | undefined;
    const initialInput = sanitizeString(body.initialInput, 2000);
    const language = ALLOWED_LANGUAGES.has(body.language) ? String(body.language) : 'Hinglish';
    const reminders = Array.isArray(body.reminders)
      ? body.reminders.slice(0, 12).map((r: unknown) => sanitizeString(r, 160)).filter(Boolean)
      : [];
    const memories = Array.isArray(body.memories)
      ? body.memories.slice(0, 12).map((m: unknown) => sanitizeString(m, 200)).filter(Boolean)
      : [];
    const docs = Array.isArray(body.docs)
      ? body.docs
          .slice(0, 3)
          .map((d: Record<string, unknown>) => ({
            name: sanitizeString(d?.name, 80),
            text: sanitizeString(d?.text, 1200),
          }))
          .filter((d: { name: string; text: string }) => d.name && d.text)
      : [];

    if (!rawWorkflow || !Array.isArray(rawWorkflow.nodes)) {
      return res.status(400).json({ error: 'Invalid workflow definition.' });
    }
    if (rawWorkflow.nodes.length > 8) {
      return res.status(400).json({ error: 'Workflows are capped at 8 nodes in mobile mode.' });
    }

    const validation = validateWorkflow(rawWorkflow);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error || 'Workflow validation failed.' });
    }

    const langHint =
      language === 'Hinglish'
        ? 'Respond in crisp, natural Hinglish.'
        : language === 'Hindi'
        ? 'Respond in clear Hindi.'
        : 'Respond in crisp English.';

    const nodeMap = new Map<string, WorkflowNode>(rawWorkflow.nodes.map((n) => [n.id, n]));
    const stages = executionStages(rawWorkflow);
    const outputs = new Map<string, string>([['_input', initialInput || 'General daily briefing.']]);
    const steps: WorkflowStepResult[] = [];
    let success = true;
    let modelUsed: string | undefined;
    const startedAll = Date.now();

    for (let stageIndex = 0; stageIndex < stages.length; stageIndex++) {
      const stageNodeIds = stages[stageIndex];
      const stageResults = await Promise.all(
        stageNodeIds.map(async (nodeId): Promise<WorkflowStepResult> => {
          const node = nodeMap.get(nodeId)!;
          const t0 = Date.now();
          const preds = getPredecessors(rawWorkflow, nodeId);
          const inputParts =
            preds.length > 0
              ? preds.map((pid) => `[${pid}]: ${outputs.get(pid) ?? ''}`).filter(Boolean)
              : [outputs.get('_input') ?? ''];
          const combinedInput = inputParts.join('\n\n');

          try {
            if (node.nodeType === 'tool') {
              const tool = (node.toolName || '').toLowerCase();
              let out = '';
              if (tool === 'reminders_read') {
                out = reminders.length > 0 ? reminders.map((r: string) => `• ${r}`).join('\n') : 'No active reminders.';
              } else if (tool === 'memory_read') {
                out = memories.length > 0 ? memories.map((m: string) => `• ${m}`).join('\n') : 'Memory vault is empty.';
              } else if (tool === 'docs_read') {
                out =
                  docs.length > 0
                    ? docs.map((d: { name: string; text: string }) => `${d.name}: ${d.text.slice(0, 400)}`).join('\n\n')
                    : 'No local docs uploaded.';
              } else {
                out = new Date().toLocaleString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });
              }
              return {
                nodeId: node.id,
                label: node.label || node.id,
                nodeType: node.nodeType,
                stageIndex,
                success: true,
                output: out,
                durationMs: Date.now() - t0,
              };
            }

            if (node.nodeType === 'transform') {
              const rawParts =
                preds.length > 0
                  ? preds.map((pid) => outputs.get(pid) ?? '')
                  : [outputs.get('_input') ?? ''];
              return {
                nodeId: node.id,
                label: node.label || node.id,
                nodeType: node.nodeType,
                stageIndex,
                success: true,
                output: applyTransform(node.transformExpr, rawParts),
                durationMs: Date.now() - t0,
              };
            }

            if (node.nodeType === 'condition') {
              const check = evaluateCondition(node.conditionExpr, combinedInput);
              return {
                nodeId: node.id,
                label: node.label || node.id,
                nodeType: node.nodeType,
                stageIndex,
                success: check.passed,
                output: check.passed
                  ? `PASS · ${check.reason}\n\n${combinedInput}`
                  : `STOPPED · ${check.reason}`,
                durationMs: Date.now() - t0,
              };
            }

            // agent / parallel / loop node via Gemini with automatic fallback
            const rolePrompt = sanitizeString(node.prompt, 800) || `Execute step "${node.label || node.id}" concisely.`;
            const { interaction, modelUsed: used } = await runInteractionWithFallback(
              {
                input: `Original user request: ${initialInput || '(none)'}\n\nUpstream stage context:\n${combinedInput.slice(0, 3500)}\n\nTask: ${rolePrompt}`,
                system_instruction: `You are OpenUltron workflow node "${node.id}" (agent profile: ${node.agent || 'simple'}). Be focused, accurate, and concise. ${langHint}`,
                generation_config: { thinking_level: 'low' },
                store: false,
              },
              `/api/ultron/workflow:${node.id}`
            );
            modelUsed = used;
            return {
              nodeId: node.id,
              label: node.label || node.id,
              nodeType: node.nodeType,
              stageIndex,
              success: true,
              output: interaction.output_text?.trim() || 'Completed.',
              durationMs: Date.now() - t0,
            };
          } catch (nodeErr) {
            const mapped = mapGeminiError(nodeErr);
            return {
              nodeId: node.id,
              label: node.label || node.id,
              nodeType: node.nodeType,
              stageIndex,
              success: false,
              output: mapped.message,
              durationMs: Date.now() - t0,
            };
          }
        })
      );

      for (const step of stageResults) {
        steps.push(step);
        outputs.set(step.nodeId, step.output);
        if (!step.success) success = false;
      }
      if (!success) break;
    }

    const lastStep = steps[steps.length - 1];
    return res.json({
      workflowName: rawWorkflow.name,
      success,
      stages,
      steps,
      finalOutput: lastStep?.output || '',
      totalDurationMs: Date.now() - startedAll,
      modelUsed,
    });
  } catch (err) {
    logRouteError('/api/ultron/workflow', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

// OpenUltron / OpenJarvis LocalFactStore background fact extractor
// Mirrors `extract_facts` writing durable user facts to `memory_facts.jsonl`.
app.post('/api/ultron/memory/extract', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.json({ facts: [] });
    }

    const body = req.body ?? {};
    const userText = sanitizeString(body.userText, 1200);
    const assistantText = sanitizeString(body.assistantText, 1200);
    if (!userText || userText.length < 8) {
      return res.json({ facts: [] });
    }

    const existingFacts = Array.isArray(body.existingFacts)
      ? body.existingFacts.map((f: unknown) => sanitizeString(f, 200)).filter(Boolean).slice(0, 30)
      : [];

    const { interaction } = await runInteractionWithFallback(
      {
        input: [
          existingFacts.length > 0
            ? `Already known facts (do NOT repeat these):\n${existingFacts.map((f: string) => `- ${f}`).join('\n')}`
            : 'No existing facts yet.',
          `User said: "${userText}"`,
          assistantText ? `Assistant replied: "${assistantText}"` : '',
          'Extract 0 to 2 short, durable facts worth remembering permanently about the user (preferences, name, city, job, device, goals, habits, relationships). Return [] if the turn is just a greeting, question, math, timer, or transient request.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        system_instruction:
          'You are OpenUltron LocalFactStore auto-extractor. Return ONLY a JSON array of objects with "text" (under 140 chars, third-person concise statement like "Lives in Mumbai" or "Prefers tea in the morning") and "category" ("preference" | "fact" | "work" | "personal"). Never invent facts not explicitly stated by the user.',
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                category: { type: 'string' },
              },
              required: ['text', 'category'],
            },
          },
        },
        store: false,
      },
      '/api/ultron/memory/extract'
    );

    const raw = interaction.output_text?.trim() || '[]';
    let parsed: Array<Record<string, unknown>> = [];
    try {
      const candidate = JSON.parse(raw);
      if (Array.isArray(candidate)) parsed = candidate;
    } catch {
      parsed = [];
    }

    const validCats = new Set(['preference', 'fact', 'work', 'personal']);
    const existingSet = new Set(existingFacts.map((f: string) => f.toLowerCase()));
    const facts = parsed
      .slice(0, 2)
      .map((item) => {
        const text = sanitizeString(item.text, 220);
        const category = validCats.has(String(item.category)) ? String(item.category) : 'fact';
        return { text, category, source: 'auto', trust: 'auto' };
      })
      .filter((item) => item.text.length >= 6 && !existingSet.has(item.text.toLowerCase()));

    return res.json({ facts });
  } catch (err) {
    logRouteError('/api/ultron/memory/extract', err);
    return res.json({ facts: [] });
  }
});

// OpenUltron signature voice endpoint (mirrors /v1/ultron/speak in codeWithNitish01/OpenUltron)
app.post('/api/ultron/speak', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'AI service key is not configured yet.', code: 'MISSING_KEY' });
    }

    const body = req.body ?? {};
    const rawText = sanitizeString(body.text, 1200);
    const text = cleanTextForSpeech(rawText);
    if (!text) {
      return res.status(400).json({ error: 'Text is required for Ultron speech synthesis.' });
    }

    const voice = ALLOWED_ULTRON_VOICES.has(String(body.voice)) ? String(body.voice) : 'Charon';
    const fxRaw = Number(body.fxAmount);
    const fxAmount = Number.isFinite(fxRaw) ? Math.max(0, Math.min(2, fxRaw)) : 0;
    const isHi = isHindiText(text);
    const cacheKey = `${voice}|${fxAmount.toFixed(1)}|${isHi ? 'hi' : 'en'}|${text}`;

    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(cached.byteLength));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Ultron-Voice-Cache', 'hit');
      return res.send(cached);
    }

    const style = isHi
      ? 'Warm, natural, calm, clear human-sounding male voice speaking fluent Hindi and Hinglish at a conversational pace.'
      : 'Warm, natural, calm, clear human-sounding male voice speaking steadily at a conversational pace.';

    const interaction = await audioAi.interactions.create({
      model: TTS_MODEL,
      input: [
        {
          type: 'text',
          text,
          annotations: [{ type: 'speech_metadata', style }],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: isHi ? 'hi-IN' : 'en-US',
            voice,
          },
        ],
      },
      store: false,
    });

    const b64 = interaction.output_audio?.data;
    if (!b64) {
      return res.status(502).json({ error: 'No audio returned by voice engine.' });
    }

    const rawWav = new Uint8Array(Buffer.from(b64, 'base64'));
    const processedWav = applyUltronFxToWav(rawWav, fxAmount);
    const outBuf = Buffer.from(processedWav);

    // Small bounded LRU-like cache (max 24 phrases)
    if (ttsCache.size >= 24) {
      const oldestKey = ttsCache.keys().next().value;
      if (oldestKey) ttsCache.delete(oldestKey);
    }
    ttsCache.set(cacheKey, outBuf);

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(outBuf.byteLength));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Ultron-Voice-Fx', fxAmount.toFixed(1));
    return res.send(outBuf);
  } catch (err) {
    logRouteError('/api/ultron/speak', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Vite 8's /@vite/client still calls transport.connect() to :24678 even
    // when hmr:false and ws:false in middlewareMode. Keep updateStyle/hotContext
    // intact and skip only the dead WebSocket connect call.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) return next();
        const patched = transformed.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in preview: skipping WebSocket connect */'
          )
          .replace(
            'throw new SendBeforeConnectError();',
            'return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(patched);
      } catch {
        return next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OpenUltron Mobile server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
