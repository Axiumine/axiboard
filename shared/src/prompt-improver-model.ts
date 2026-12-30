// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-model.js — the prompt improver's rules, for the desktop
// (main process and window) and the phone.
//
// The improver rewrites the prompt the user is writing to a session's CLI
// (Claude Code, Codex, OpenCode) before it is sent. The desktop runs the CLI
// the user is already signed in to, once and out of sight (`claude -p`,
// `codex exec --ephemeral`, `opencode run`): no API key. What it sends is
// the improver prompt the user can edit (DEFAULT_TEMPLATE when they have not)
// with, after it, a context block the app builds and the editor never shows:
// the session's CLI, the last turns of the conversation, and the commands,
// skills, custom commands and MCP servers the session has, with the exact
// way to call each and the instruction to use one only when it clearly fits
// (CAPABILITIES_INSTRUCTION: the app's, so no improver prompt drops it). The reply is the rewritten prompt, inside
// <improved_prompt></improved_prompt>.
//
// Here: the settings and their checks, the template's placeholders, the
// context block and the reading of the reply. Shared with the phone app
// (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

export type ImproverCli = 'claude' | 'codex' | 'opencode';
export type ImproverEngine = 'session' | ImproverCli;
export type ImproverMode = 'recent' | 'none';

export interface PromptImproverSettings {
  enabled: boolean;
  /** Ask before improving (the phone; the desktop's window is the question). */
  confirm: boolean;
  /** 'session' = the CLI of the session. */
  engine: ImproverEngine;
  /** 'recent' adds the last turns of the conversation, 'none' only the prompt. */
  context: ImproverMode;
  recentTurns: number;
  /** A model per CLI; '' = the CLI's own default. */
  models: Record<ImproverCli, string>;
  timeoutSec: number;
  /** The user's improver prompt; null = DEFAULT_TEMPLATE. */
  template: string | null;
}

export interface CatalogEntryLike {
  kind: string;
  command: string;
  name?: string;
  inputArgs?: string;
  description?: string;
  flags?: string[];
  bundled?: string;
}

export interface RecentTurn {
  role: 'user' | 'assistant';
  text: string;
}

type ImproverInput = {
  template?: string | null;
  prompt: string;
  cli: string;
  version?: string;
  project?: string;
  mode?: ImproverMode;
  recent?: readonly RecentTurn[];
  entries?: readonly CatalogEntryLike[];
};

const ENGINES: readonly ImproverEngine[] = ['session', 'claude', 'codex', 'opencode'];
const CLIS: readonly ImproverCli[] = ['claude', 'codex', 'opencode'];
// `fork` (the whole conversation, through a hidden fork of the session) is
// alternative B, not built yet: prompt-improver-alternative-b-g.md.
const MODES: readonly ImproverMode[] = ['recent', 'none'];
const CLI_LABELS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

const MAX_PROMPT = 32768;
const MAX_TEMPLATE = 32768;
const MAX_TURNS = 20;
const MIN_TIMEOUT = 20;
const MAX_TIMEOUT = 600;

const DEFAULT_TEMPLATE = [
  'You rewrite a prompt that a developer is about to send to {{cli}}, a coding agent working in the project "{{project}}". Make the agent\'s result better; do not do the task yourself.',
  '',
  'Rewrite the prompt so that it:',
  "- keeps the author's goal, scope and language: write in the language of the prompt, and keep code, paths, identifiers and commands exactly as written;",
  '- states the action explicitly (implement, fix, explain, review…) and what counts as done;',
  '- carries the context the agent cannot find in the repository: the symptom and how to reproduce a bug, constraints, what must not change, a preferred approach;',
  '- names files, symbols or commands only when the prompt or the context below gives them; never invent paths, requirements or facts;',
  '- when the task changes code, asks for a check the agent can run (tests, build, lint, a reproduction) and for its result in the final report;',
  '- leaves out filler, capitalised emphasis and generic advice such as "think step by step";',
  '- stays as short as the task allows: if the prompt is already clear, change little.',
  '',
  'If something essential is missing and cannot be inferred, end with one line asking the agent to ask about it before starting.',
  '',
  'Do not run tools and do not answer the prompt. Reply only with the rewritten prompt inside <improved_prompt></improved_prompt>.',
  '',
  '{{prompt}}',
].join('\n');

// What the CLI is told it is (Claude's --system-prompt): a short role, the
// template carries the rules.
const SYSTEM_PROMPT = 'You improve prompts for coding agents. You never run tools and never do the task; you reply only with the rewritten prompt.';

const PLACEHOLDERS: readonly { name: string; description: string }[] = [
  { name: '{{prompt}}', description: "The prompt to improve, with the app's context just before it. Without it, both go at the end." },
  { name: '{{cli}}', description: 'The CLI of the session: Claude Code, Codex or OpenCode.' },
  { name: '{{project}}', description: 'The name of the project folder.' },
];

const DEFAULT_SETTINGS: PromptImproverSettings = {
  enabled: true,
  confirm: true,
  engine: 'session',
  context: 'recent',
  recentTurns: 6,
  models: { claude: '', codex: '', opencode: '' },
  timeoutSec: 120,
  template: null,
};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isEngine = (v: unknown): v is ImproverEngine => ENGINES.some((engine) => engine === v);
const isMode = (v: unknown): v is ImproverMode => MODES.some((mode) => mode === v);
const isCli = (v: unknown): v is ImproverCli => CLIS.some((cli) => cli === v);
const isInteger = (v: unknown): v is number => Number.isInteger(v);
const MODEL_RE = /^[\w.:/#@+-]{0,120}$/;

/** A stored whole number kept within its bounds; anything else takes the default. */
const within = (value: unknown, least: number, most: number, fallback: number): number => (isInteger(value) ? Math.min(most, Math.max(least, value)) : fallback);

/** The stored model of each CLI that is a plain model name; '' (the CLI's own) for the others. */
function storedModels(models: unknown): Record<ImproverCli, string> {
  const out = { ...DEFAULT_SETTINGS.models };
  if (!isObject(models)) return out;
  for (const cli of CLIS) {
    const m = models[cli];
    if (typeof m === 'string' && MODEL_RE.test(m.trim())) out[cli] = m.trim();
  }
  return out;
}

/** Whether a stored template is one the user wrote. */
const isOwnTemplate = (template: unknown): template is string => typeof template === 'string' && !!template.trim() && template.length <= MAX_TEMPLATE && template !== DEFAULT_TEMPLATE;

/**
 * Settings with every field, from whatever is stored: a missing or wrong
 * value takes its default. `template: null` is the default template, so a
 * better default reaches whoever never changed it.
 */
function normalizeSettings(raw: unknown): PromptImproverSettings {
  const s = isObject(raw) ? raw : {};
  return {
    enabled: typeof s.enabled === 'boolean' ? s.enabled : DEFAULT_SETTINGS.enabled,
    confirm: typeof s.confirm === 'boolean' ? s.confirm : DEFAULT_SETTINGS.confirm,
    engine: isEngine(s.engine) ? s.engine : DEFAULT_SETTINGS.engine,
    context: isMode(s.context) ? s.context : DEFAULT_SETTINGS.context,
    recentTurns: within(s.recentTurns, 0, MAX_TURNS, DEFAULT_SETTINGS.recentTurns),
    models: storedModels(s.models),
    timeoutSec: within(s.timeoutSec, MIN_TIMEOUT, MAX_TIMEOUT, DEFAULT_SETTINGS.timeoutSec),
    template: isOwnTemplate(s.template) ? s.template : DEFAULT_SETTINGS.template,
  };
}

const booleanError = (name: string, value: unknown): string | null => (typeof value === 'boolean' ? null : `${name} must be true or false.`);
const rangeError = (name: string, value: unknown, [least, most]: readonly [number, number]): string | null => (isInteger(value) && value >= least && value <= most ? null : `${name} must be a whole number from ${least} to ${most}.`);

function modelsError(models: unknown): string | null {
  if (!isObject(models)) return 'models must be an object.';
  for (const [cli, m] of Object.entries(models)) {
    if (!isCli(cli)) return `Unknown CLI in models: ${cli}.`;
    if (typeof m !== 'string' || !MODEL_RE.test(m.trim())) return `The model for ${cli} is not a plain model name.`;
  }
  return null;
}

function templateError(template: unknown): string | null {
  if (template === null) return null;
  if (typeof template !== 'string') return 'template must be text or null.';
  return template.length > MAX_TEMPLATE ? `The improver prompt is longer than ${MAX_TEMPLATE} characters.` : null;
}

// What is wrong with the value of each setting, or null; checked in this order.
const CHECKS: readonly [keyof PromptImproverSettings, (value: unknown) => string | null][] = [
  ['enabled', (value) => booleanError('enabled', value)],
  ['confirm', (value) => booleanError('confirm', value)],
  ['engine', (value) => (isEngine(value) ? null : `engine must be one of ${ENGINES.join(', ')}.`)],
  ['context', (value) => (isMode(value) ? null : `context must be one of ${MODES.join(', ')}.`)],
  ['recentTurns', (value) => rangeError('recentTurns', value, [0, MAX_TURNS])],
  ['timeoutSec', (value) => rangeError('timeoutSec', value, [MIN_TIMEOUT, MAX_TIMEOUT])],
  ['models', modelsError],
  ['template', templateError],
];

/** The first thing wrong with settings sent to be saved, or null. */
function settingsError(raw: Record<string, unknown>): string | null {
  const known = new Set(Object.keys(DEFAULT_SETTINGS));
  const unknown = Object.keys(raw).find((key) => !known.has(key));
  if (unknown !== undefined) return `Unknown setting: ${unknown}.`;
  for (const [key, check] of CHECKS) {
    const error = key in raw ? check(raw[key]) : null;
    if (error !== null) return error;
  }
  return null;
}

/**
 * Checks settings sent to be saved (from the window or a phone): the same
 * fields as normalizeSettings, but a wrong value is an error, not a default.
 * `{ ok: true, value }` (normalized) or `{ ok: false, error }`.
 */
function validateSettings(raw: unknown): { ok: true; value: PromptImproverSettings } | { ok: false; error: string } {
  if (!isObject(raw)) return { ok: false, error: 'Settings must be an object.' };
  const error = settingsError(raw);
  return error === null ? { ok: true, value: normalizeSettings(raw) } : { ok: false, error };
}

/** The improver prompt in use: the user's, or the default. */
function templateOf(settings: { template?: string | null } | null | undefined): string {
  const t = settings && settings.template;
  return typeof t === 'string' && t.trim() ? t : DEFAULT_TEMPLATE;
}

/** The CLI that runs the improvement for a session of `runtime`. */
function engineFor(settings: { engine?: ImproverEngine } | null | undefined, runtime?: string): ImproverCli {
  const engine = settings && settings.engine;
  if (engine && engine !== 'session' && CLIS.includes(engine)) return engine;
  return isCli(runtime) ? runtime : 'claude';
}

/** The CLI's name for people. */
function cliLabel(cli: string | null | undefined): string {
  return CLI_LABELS[String(cli)] || cli || 'CLI';
}

// Text without control characters, except new lines and tabs.
function cleanMultiline(text: unknown): string {
  return (
    textOf(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex -- control characters are what it takes out
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
  );
}

// One line, at most `max` characters, cut at a word.
function oneLine(text: unknown, max: number): string {
  const s = textOf(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function firstSentence(text: unknown, max: number): string {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one run of spaces, then an anchored pattern with one lazy repetition: both linear
  const s = textOf(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(s);
  return oneLine(m ? m[1] : s, max);
}

// The app's own tags around the prompt and around the conversation.
const PROMPT_TAGS = /<\/?(?:user_prompt|axiboard_context)>/gi;
const TURN_TAGS = /<\/?(?:recent_conversation|axiboard_context|user_prompt)>/gi;

// Keeps a tag the user typed from closing the app's own.
function neutralize(text: string, tags: RegExp): string {
  return text.replace(tags, (m: string) => m.replace('<', '‹').replace('>', '›'));
}

const INVOCATION_RULES: Record<string, readonly string[]> & Record<'claude', readonly string[]> = {
  claude: [
    'A slash command or skill (/name) only runs when it is the very first thing in the message, and only one per message. Put at most one at the start; ask for any other skill in words ("use the <name> skill").',
    'MCP servers are used through their tools: name the server in words ("use the <name> MCP server to …").',
  ],
  codex: ['Skills are called with $name anywhere in the message, several if needed.', 'A slash command (/name, /prompts:name) only runs when it is the very first thing in the message.', 'MCP servers are used through their tools: name the server in words ("use the <name> MCP server to …").'],
  opencode: ['A command (/name) only runs when it is the very first thing in the message.', 'Skills can be mentioned anywhere in the message with the syntax listed.', 'MCP servers are used through their tools: name the server in words ("use the <name> MCP server to …").'],
};

// At the head of the list of what the session has, whatever the improver prompt says.
const CAPABILITIES_INSTRUCTION = 'Before rewriting, check this list for a command, skill or MCP server that fits the task. Use one only when it clearly fits, with the exact syntax given here, and only a few; otherwise use none.';

/** How commands, skills and MCP servers are called in a message to `cli`. */
function invocationRules(cli: string | null | undefined): readonly string[] {
  return INVOCATION_RULES[cli ?? ''] || INVOCATION_RULES.claude;
}

const SKIP_FLAGS: string[] = ['endsSession', 'replacesConversation', 'account', 'opensMenu'];

/** Whether an entry is of a kind a prompt may call: of the CLI's own commands, only one that runs a task or is a bundled skill. */
function isCallable(e: CatalogEntryLike): boolean {
  if (e.kind === 'skill' || e.kind === 'custom' || e.kind === 'mcp') return true;
  return e.kind === 'slash' && (!!e.bundled || (e.flags || []).includes('runsTask'));
}

function isOffered(e: CatalogEntryLike | null | undefined): boolean {
  if (!e || typeof e.command !== 'string' || !e.command) return false;
  return !(e.flags || []).some((f) => SKIP_FLAGS.includes(f)) && isCallable(e);
}

/**
 * The catalog entries worth offering in a prompt: skills, custom commands
 * and MCP servers, and the CLI's own slash commands that run a task or are
 * a bundled skill (not /clear, /exit, /login, a menu…).
 */
function usefulEntries<T extends CatalogEntryLike>(entries: readonly (T | null | undefined)[] | null | undefined): T[] {
  return (entries || []).filter((e): e is T => isOffered(e));
}

// Letters of any script where the engine knows \p{…}, ASCII ones elsewhere.
let NOT_WORD: RegExp;
try {
  NOT_WORD = new RegExp('[^\\p{L}\\p{N}]+', 'u');
} catch {
  NOT_WORD = /[^a-z0-9]+/;
}
const words = (s: unknown): Set<string> =>
  new Set(
    textOf(s || '')
      .toLowerCase()
      .split(NOT_WORD)
      .filter((w) => w.length > 2),
  );

/** How a capability is written in the list: the exact syntax, or the server's name. */
function syntaxOf(entry: CatalogEntryLike): string {
  if (entry.kind === 'mcp') return `MCP server "${oneLine(entry.name || entry.command, 80)}"`;
  const args = entry.inputArgs ? ` ${oneLine(entry.inputArgs, 60)}` : '';
  return `${oneLine(entry.command, 120)}${args}`;
}

/**
 * The list of what the session can call, for the context block: each line
 * the syntax and the first sentence of its description, the ones sharing
 * words with the prompt first. Past `maxChars` only names follow, and past
 * twice that a count.
 */
function capabilitiesBlock(entries: readonly (CatalogEntryLike | null | undefined)[] | null | undefined, prompt: string | null | undefined, options?: { maxChars?: number }): string {
  const { maxChars = 16000 } = options || {};
  const useful = usefulEntries(entries);
  if (!useful.length) return '';
  const promptWords = words(prompt);
  const ranked = useful
    .map((entry, index) => {
      const own = words(`${entry.name} ${entry.description || ''}`);
      let shared = 0;
      for (const w of own) if (promptWords.has(w)) shared++;
      return { entry, index, shared };
    })
    .sort((a, b) => b.shared - a.shared || a.index - b.index);
  const lines: string[] = [];
  const namesOnly: string[] = [];
  let used = 0;
  let left = 0;
  for (const { entry } of ranked) {
    const desc = firstSentence(entry.description, 200);
    const about = desc ? ` — ${desc}` : '';
    const line = `- ${syntaxOf(entry)}${about}`;
    if (used + line.length + 1 <= maxChars) {
      lines.push(line);
      used += line.length + 1;
    } else if (used + syntaxOf(entry).length + 2 <= maxChars * 2) {
      namesOnly.push(syntaxOf(entry));
      used += syntaxOf(entry).length + 2;
    } else {
      left++;
    }
  }
  if (namesOnly.length) lines.push(`- Also available (no description): ${namesOnly.join(', ')}`);
  if (left) lines.push(`- And ${left} more not listed.`);
  return lines.join('\n');
}

/** A turn as a transcript may give it: of another role, or with no text. */
type GivenTurn = { role: string; text?: string | null } | null | undefined;

const isSaid = (turn: GivenTurn): turn is RecentTurn => !!turn && (turn.role === 'user' || turn.role === 'assistant') && !!textOf(turn.text || '').trim();

/**
 * The last turns of the conversation, for the context block: `turns` is a
 * list of `{ role: 'user' | 'assistant', text }`, oldest first. The newest
 * are kept, each cut to `perTurn` characters, all within `maxChars`.
 */
function recentBlock(turns: readonly GivenTurn[] | null | undefined, options?: { perTurn?: number; maxChars?: number }): string {
  const { perTurn = 1500, maxChars = 8000 } = options || {};
  const out: string[] = [];
  let used = 0;
  const list = (turns || []).filter(isSaid);
  for (const turn of list.reverse()) {
    const text = cleanMultiline(turn.text).trim();
    const cut = text.length > perTurn ? `${text.slice(0, perTurn).trimEnd()}…` : text;
    const block = `[${turn.role}]\n${cut}`;
    if (used + block.length > maxChars) break;
    out.unshift(block);
    used += block.length + 2;
  }
  return out.join('\n\n');
}

/** The template with its placeholders filled; `{{prompt}}` becomes `promptBlock`. */
function fillTemplate(template: string, values: { prompt?: string; cli?: string; project?: string } | null | undefined): string {
  const { prompt = '', cli = '', project = '' } = values || {};
  const text = textOf(template || '');
  const filled = text.replace(/\{\{\s*(cli|project)\s*}}/g, (_: string, key: string) => (key === 'cli' ? cli : project));
  if (/\{\{\s*prompt\s*}}/.test(filled)) return filled.replace(/\{\{\s*prompt\s*}}/g, () => prompt);
  return `${filled.trimEnd()}\n\n${prompt}`;
}

/** The line of the context that says which session the prompt is for. */
function sessionTag(label: string, version: string | undefined, project: string | undefined): string {
  const versionText = version ? ` version="${oneLine(version, 40)}"` : '';
  const projectText = project ? ` project="${oneLine(project, 120).replace(/"/g, "'")}"` : '';
  return `<session cli="${label}"${versionText}${projectText} />`;
}

/**
 * What the CLI receives: the improver prompt (the user's or the default),
 * and where it says {{prompt}} (or at the end) the app's context block and
 * the prompt to improve.
 *
 *   input = { template, prompt, cli, version?, project?, mode?, recent?, entries? }
 */
function buildImproverInput(input: ImproverInput | null | undefined): string {
  const given: Partial<ImproverInput> = input || {};
  const { prompt, cli, version, project, mode = 'recent', recent, entries } = given;
  const label = cliLabel(cli);
  const userPrompt = neutralize(cleanMultiline(prompt).trim(), PROMPT_TAGS);
  const parts: string[] = [sessionTag(label, version, project)];
  if (mode === 'recent') {
    const turns = recentBlock(recent);
    if (turns) parts.push(`<recent_conversation>\nThe last turns of the session the prompt is for, oldest first:\n\n${neutralize(turns, TURN_TAGS)}\n</recent_conversation>`);
  }
  const caps = capabilitiesBlock(entries, prompt);
  if (caps) {
    const rules = invocationRules(cli)
      .map((r) => `- ${r}`)
      .join('\n');
    // The app's own instruction, not the template's: an edited improver prompt cannot drop it.
    parts.push(`<available_capabilities>\n${CAPABILITIES_INSTRUCTION}\n\nHow to call them in a message to ${label}:\n${rules}\n\nWhat this session has:\n${caps}\n</available_capabilities>`);
  }
  const context = `<axiboard_context>\n${parts.join('\n\n')}\n</axiboard_context>`;
  const promptBlock = `${context}\n\n<user_prompt>\n${userPrompt}\n</user_prompt>`;
  return fillTemplate(templateOf(input), { prompt: promptBlock, cli: label, project: oneLine(project || '', 120) });
}

/**
 * The rewritten prompt in a reply: the last <improved_prompt> block (an
 * unclosed one runs to the end), or the whole reply when there is none.
 * Null when nothing is left.
 */
function extractImproved(output: string): string | null {
  const text = cleanMultiline(output);
  const open = text.toLowerCase().lastIndexOf('<improved_prompt>');
  let body = text;
  if (open >= 0) {
    const start = open + '<improved_prompt>'.length;
    const close = text.toLowerCase().indexOf('</improved_prompt>', start);
    body = close >= 0 ? text.slice(start, close) : text.slice(start);
  }
  // trimEnd() takes what \s matches, in one pass.
  body = body.replace(/^\n+/, '').trimEnd();
  return body.trim() ? body : null;
}

/** Checks a prompt sent to be improved: `{ ok, error? }`. */
function checkPrompt(prompt: unknown): { ok: boolean; error?: string } {
  if (typeof prompt !== 'string' || !prompt.trim()) return { ok: false, error: 'There is no prompt to improve.' };
  if (prompt.length > MAX_PROMPT) return { ok: false, error: `The prompt is longer than ${MAX_PROMPT} characters.` };
  return { ok: true };
}

export {
  ENGINES,
  CLIS,
  MODES,
  DEFAULT_TEMPLATE,
  DEFAULT_SETTINGS,
  SYSTEM_PROMPT,
  PLACEHOLDERS,
  MAX_PROMPT,
  MAX_TEMPLATE,
  normalizeSettings,
  validateSettings,
  templateOf,
  engineFor,
  cliLabel,
  invocationRules,
  usefulEntries,
  capabilitiesBlock,
  recentBlock,
  fillTemplate,
  buildImproverInput,
  extractImproved,
  checkPrompt,
  cleanMultiline,
};
