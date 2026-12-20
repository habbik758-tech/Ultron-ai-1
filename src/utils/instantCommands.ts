import {
  ACCENTS,
  type AccentKey,
  type Language,
  type Look,
  type TabId,
  type SourcesSubTab,
} from '../types';
import {
  buildDislikesReply,
  buildIntroLine,
  buildLikesReply,
  buildStatusLine,
  buildThanksLine,
  pickSignatureDialogue,
} from '../lib/ultronPersona';
import { parseQuickMath } from './ultronLogic';

export interface PersonaContext {
  language?: Language;
  callMe?: string;
  likes?: string[];
  dislikes?: string[];
}

export const STOP_WORDS_RE =
  /^\s*(ok(ay)?\s+)?(ultron\s+)?(stop|wait|hold on|enough|shut up|quiet|ruko|bas|chup)\b[\s.!,]*(ultron|please)?[\s.!]*$/i;

export const NEW_CHAT_RE =
  /^\W*(ultron\W+)?(start (a )?)?(new|fresh) (conversation|chat)\W*$|^\W*(ultron\W+)?forget (this|our) (conversation|chat)\W*$/i;

export const LEARN_VOICE_RE = /\b(learn|train on|record|set up|remember) my voice\b/i;

export type InstantCommandResult =
  | { handled: false }
  | { handled: true; type: 'stop'; reply: string }
  | { handled: true; type: 'new_chat'; reply: string }
  | { handled: true; type: 'learn_voice'; reply: string }
  | { handled: true; type: 'look'; look: Look; reply: string }
  | { handled: true; type: 'accent'; accent: AccentKey; reply: string }
  | { handled: true; type: 'navigate'; tab: TabId; subTab?: SourcesSubTab; reply: string }
  | { handled: true; type: 'timer'; seconds: number; label: string; reply: string }
  | { handled: true; type: 'answer'; reply: string };

export function matchInstantCommand(
  input: string,
  now = new Date(),
  persona?: PersonaContext
): InstantCommandResult {
  const clean = input.trim();
  if (!clean) return { handled: false };
  const lower = clean.toLowerCase();
  const lang: Language = persona?.language ?? 'Hinglish';
  const callMe = persona?.callMe ?? 'sir';

  // Stop words
  if (STOP_WORDS_RE.test(clean)) {
    return { handled: true, type: 'stop', reply: 'Stopped.' };
  }

  // New conversation
  if (NEW_CHAT_RE.test(clean)) {
    return { handled: true, type: 'new_chat', reply: 'Fresh conversation started.' };
  }

  // Learn voice ID
  if (LEARN_VOICE_RE.test(clean)) {
    return { handled: true, type: 'learn_voice', reply: 'Opening Voice ID calibration.' };
  }

  // Look toggle: Humanoid / Sentinel vs Orb
  if (/\b(humanoid|sentinel)\s*(mode|look|face)?\b/i.test(lower)) {
    return { handled: true, type: 'look', look: 'humanoid', reply: 'Switching to Sentinel humanoid mode.' };
  }
  if (/\b(orb\s*mode|neural\s*orb|switch\s*to\s*orb)\b/i.test(lower)) {
    return { handled: true, type: 'look', look: 'orb', reply: 'Switching to Neural Orb mode.' };
  }

  // Accent color switchers
  for (const key of Object.keys(ACCENTS) as AccentKey[]) {
    const label = ACCENTS[key].label.toLowerCase();
    if (lower.includes(label) || lower === key || lower === `${key} mode` || lower === `color ${key}`) {
      return { handled: true, type: 'accent', accent: key, reply: `Accent set to ${ACCENTS[key].label}.` };
    }
  }

  // Instant navigation
  if (/^(open|show|go to)?\s*(vision|camera)(\s*mode)?$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'vision', reply: 'Opening Vision mode.' };
  }
  if (/^(open|show|go to|start)?\s*pilot(\s*mode)?$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'pilot', reply: 'Opening Pilot mode.' };
  }
  if (/^(open|show|go to)?\s*agents?$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'agents', reply: 'Opening Agents console.' };
  }
  if (/^(open|show|go to)?\s*(dashboard|system|overview)$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'dashboard', reply: 'Opening System Dashboard.' };
  }
  if (/^(open|show|go to)?\s*(logs?|trace)$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'logs', reply: 'Opening Logs.' };
  }
  if (/^(open|show|go to)?\s*settings?$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'settings', reply: 'Opening Settings.' };
  }
  if (/^(open|show|go to)?\s*chat$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'chat', reply: 'Opening Chat.' };
  }
  if (/^(open|show|go to)?\s*(reminders?)$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'sources', subTab: 'reminders', reply: 'Opening Reminders.' };
  }
  if (/^(open|show|go to)?\s*(memory|vault)$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'sources', subTab: 'memory', reply: 'Opening Memory Vault.' };
  }
  if (/^(open|show|go to)?\s*(data\s*sources?|sources?|docs?)$/i.test(lower)) {
    return { handled: true, type: 'navigate', tab: 'sources', subTab: 'docs', reply: 'Opening Data Sources.' };
  }

  // Time / Date instant commands (English + Hinglish)
  if (/\b(what('s| is) the time|current time|time kya hua|kitne baje|kya time hai)\b/i.test(lower)) {
    const t = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return { handled: true, type: 'answer', reply: `It is ${t}.` };
  }
  if (/\b(what('s| is) the date|today'?s date|aaj ki date|aaj kaun sa din|what day is it)\b/i.test(lower)) {
    const d = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return { handled: true, type: 'answer', reply: `Today is ${d}.` };
  }

  // Personality & tastes ("Pasand / Na-Pasand") — check dislikes BEFORE likes so "pasand nahi" matches correctly
  if (
    /\b(what do you dislike|your dislikes|things you hate|what you hate|tumhe kya pasand nahi|kya pasand nahi|aapko kya pasand nahi|na\s*pasand|kya nafrat)\b/i.test(
      lower
    )
  ) {
    return {
      handled: true,
      type: 'answer',
      reply: buildDislikesReply(persona?.dislikes ?? [], lang, callMe),
    };
  }
  if (
    /\b(what do you like|your likes|your favou?rites?|tumhe kya pasand|kya pasand hai|aapko kya pasand|pasand kya)\b/i.test(
      lower
    )
  ) {
    return {
      handled: true,
      type: 'answer',
      reply: buildLikesReply(persona?.likes ?? [], lang, callMe),
    };
  }
  if (
    /^\s*(ultron\s+)?(who are you|what are you|introduce yourself|tell me about yourself|tum kaun ho|aap kaun ho|apna intro(\s+do)?|kaun hai tu)\b[\s?!.]*$/i.test(
      clean
    )
  ) {
    return {
      handled: true,
      type: 'answer',
      reply: buildIntroLine(lang, callMe),
    };
  }
  if (
    /\b(say (a|an|your) (dialogue|line|quote)|ultron (dialogue|line|quote)|dialogue sunao|koi dialogue|koi line bolo|ek line bolo)\b/i.test(
      lower
    )
  ) {
    return {
      handled: true,
      type: 'answer',
      reply: pickSignatureDialogue(lang),
    };
  }
  if (
    /^\s*(ultron\s+)?(how are you|kaise ho|kya haal(\s+hai)?|how's it going|subah kaisi)\b[\s?!.]*$/i.test(
      clean
    )
  ) {
    return {
      handled: true,
      type: 'answer',
      reply: buildStatusLine(lang, callMe),
    };
  }
  if (/^\s*(ultron\s+)?(thanks|thank you|shukriya|dhanyavaad|thx)\b[\s.!]*$/i.test(clean)) {
    return {
      handled: true,
      type: 'answer',
      reply: buildThanksLine(lang, callMe),
    };
  }

  // Instant timer ("5 minute ka timer lagao", "set timer for 30s")
  const timerMatch = lower.match(
    /(?:set\s+(?:a\s+)?)?timer\s+(?:for\s+)?(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/i
  ) || lower.match(
    /(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\s*(?:ka\s+)?timer/i
  );
  if (timerMatch) {
    const qty = Number(timerMatch[1]);
    const unit = timerMatch[2].toLowerCase();
    const mult = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
    const seconds = Math.max(5, Math.min(36000, Math.round(qty * mult)));
    const label = `${qty}${unit.startsWith('h') ? 'h' : unit.startsWith('m') ? 'm' : 's'} timer`;
    return {
      handled: true,
      type: 'timer',
      seconds,
      label,
      reply: `Started a ${label} right away.`,
    };
  }

  // Instant arithmetic ("calc 12 + 30" or bare "12 * 8")
  const calcMatch = clean.match(/^(?:calc(?:ulate)?|math|what is)\s+([0-9+\-*/().%\s×÷]+)\??$/i);
  const expr = calcMatch ? calcMatch[1] : /^[0-9+\-*/().%\s×÷]{3,}$/.test(clean) && /[+\-*/%×÷]/.test(clean) ? clean : '';
  if (expr) {
    const val = parseQuickMath(expr);
    if (val !== null) {
      return { handled: true, type: 'answer', reply: `${expr.trim()} = ${val}` };
    }
  }

  return { handled: false };
}

export const SLASH_COMMANDS = [
  { cmd: '/vision', desc: 'Open single-frame Vision camera' },
  { cmd: '/pilot', desc: 'Open Pilot multi-step planner' },
  { cmd: '/humanoid', desc: 'Switch HUD to Sentinel humanoid hologram' },
  { cmd: '/orb', desc: 'Switch HUD to Neural Orb' },
  { cmd: '/agents', desc: 'Open Agents console' },
  { cmd: '/dashboard', desc: 'Open System Dashboard' },
  { cmd: '/logs', desc: 'Open live trace Logs' },
  { cmd: '/sources', desc: 'Open Data Sources & Memory' },
  { cmd: '/voice', desc: 'Start Voice ID calibration' },
  { cmd: '/dialogue', desc: 'Hear an Ultron signature line' },
  { cmd: '/new', desc: 'Start a fresh conversation' },
  { cmd: '/accent neon', desc: 'Switch theme accent to Neon blue' },
  { cmd: '/accent gold', desc: 'Switch theme accent to Gold' },
];
