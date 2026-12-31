// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// command-catalog-model.js — the command catalog's rules, for the desktop's
// palette and the phone's sheet.
//
// The catalog lists what a CLI understands: its slash commands, its skills
// and custom commands, MCP servers, its own commands and flags, its keyboard
// shortcuts (entries built by the desktop, src/main/command-catalog.ts).
// Here: the tabs, the search, what a pick types into a session, and when
// "Run" (the text, then Enter) is allowed.
//
// A pick types the command and a space, never Enter: the CLI's prompt may
// already hold text or a question, which the app cannot see. Run is a gesture
// of its own, only for a command that needs no argument while the session is
// idle, and it asks first for a command that ends the session, replaces the
// conversation, signs in or out or writes files.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

export type CatalogCli = 'claude' | 'codex' | 'opencode';
export type CommandKind = 'slash' | 'cli' | 'flag' | 'skill' | 'custom' | 'mcp' | 'shortcut';
export type CommandFlag = 'endsSession' | 'replacesConversation' | 'account' | 'writesFiles' | 'opensMenu' | 'runsTask' | 'runsWhileBusy';
export type CommandSource = 'official-docs' | 'cli-source' | 'cli-completion' | 'project' | 'user' | 'plugin' | 'config';

export interface CommandDoc {
  /** `${cli}:${kind}:${name}`, unique in a catalog. */
  id: string;
  cli: CatalogCli;
  kind: CommandKind;
  /** What is typed: "/compact", "claude -p", "--output-format", "$deploy". */
  command: string;
  name: string;
  aliases?: string[];
  /** "[instructions]", "<path>". */
  inputArgs?: string;
  argsRequired?: boolean;
  /** ["text", "json", "stream-json"]. */
  acceptedValues?: string[];
  description: string;
  outputBehavior?: string;
  example?: string;
  /** The CLI version the entry needs, "2.1.221". */
  requires?: string;
  flags?: CommandFlag[];
  /** A bundled skill or workflow of the CLI. */
  bundled?: 'skill' | 'workflow';
  /** A section of the docs ("General controls"). */
  group?: string;
  source: CommandSource;
  /** Where a user's entry comes from: a plugin's name, a file relative to its folder. */
  origin?: string;
  docUrl?: string;
}

export interface CommandCatalog {
  cli: CatalogCli;
  /** A CLI's session, or a plain shell. */
  target: 'agent' | 'terminal';
  version: { session?: string; installed?: string; source?: string };
  docs: { generatedAt?: string; refreshedAt?: string; origin: 'bundled' | 'refreshed' };
  entries: CommandDoc[];
  notes?: string[];
}

/** The session's state as the apps keep it. */
export type CatalogSessionState = 'attention' | 'busy' | 'subagent' | 'running' | 'idle';

export type CatalogTab = { id: 'commands' | 'custom' | 'mcp' | 'cli' | 'shortcuts'; label: string };
export type CommandInsertion = { mode: 'insert' | 'copy'; text: string };
export type CommandBadge = { id: 'bundled' | 'source' | 'danger' | 'menu' | 'task' | 'requires' | 'newer'; label: string };

const TABS: readonly (CatalogTab & { kinds: CommandKind[] })[] = [
  { id: 'commands', label: 'Commands', kinds: ['slash'] },
  { id: 'custom', label: 'Skills & custom', kinds: ['skill', 'custom'] },
  { id: 'mcp', label: 'MCP', kinds: ['mcp'] },
  { id: 'cli', label: 'CLI', kinds: ['cli', 'flag'] },
  { id: 'shortcuts', label: 'Shortcuts', kinds: ['shortcut'] },
];
const TAB_OF: Record<string, CatalogTab['id'] | undefined> = {};
for (const tab of TABS) for (const kind of tab.kinds) TAB_OF[kind] = tab.id;

const CLI_LABELS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const BUSY = new Set<string>(['busy', 'subagent']);
const PROMPT_KINDS = new Set<string>(['slash', 'skill', 'custom', 'mcp']);

/** The tab an entry is listed in. */
function tabOf(entry: CommandDoc | null | undefined): CatalogTab['id'] {
  const kind = entry?.kind;
  return (kind && TAB_OF[kind]) || 'commands';
}

/**
 * The tabs that have entries, in order; in a plain terminal the CLI's own
 * commands come first, as they are what a shell can run.
 */
function tabsFor(catalog: Pick<CommandCatalog, 'entries' | 'target'> | null | undefined): CatalogTab[] {
  const entries = (catalog && catalog.entries) || [];
  const used = new Set(entries.map(tabOf));
  const tabs = TABS.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, label: t.label }));
  if (catalog && catalog.target === 'terminal') {
    const cli = tabs.findIndex((t) => t.id === 'cli');
    if (cli > 0) tabs.unshift(...tabs.splice(cli, 1));
  }
  return tabs;
}

const fold = (s: unknown): string => textOf(s || '').toLowerCase();
const bare = (s: unknown): string => fold(s).replace(/^[/$@-]+/, '');

/** How a name matches the query: it is the query, starts with it, has a word that does, or holds it; -1 when not. */
function nameRank(names: string[], q: string): number {
  const ways: ((name: string) => boolean)[] = [(n) => n === q, (n) => n.startsWith(q), (n) => n.split(/[\s:._/-]+/).some((w) => w.startsWith(q)), (n) => n.includes(q)];
  return ways.findIndex((matches) => names.some(matches));
}

/** 4 when the description, output, group or origin of an entry hold every word of the query, else -1. */
function textRank(entry: CommandDoc, q: string): number {
  const text = fold(`${entry.description || ''} ${entry.outputBehavior || ''} ${entry.group || ''} ${entry.origin || ''}`);
  return q.split(/\s+/).every((w) => text.includes(w)) ? 4 : -1;
}

function score(entry: CommandDoc, q: string): number {
  const rank = nameRank([entry.name, entry.command, ...(entry.aliases || [])].map(bare), q);
  return rank >= 0 ? rank : textRank(entry, q);
}

/**
 * The entries of a tab (all when `tab` is null) that match `query`, best
 * first: a name that is the query, then names that start with it, then a
 * word of a name, then any part of a name, then the description. With
 * `tabs` (tab ids in the order shown), the matches stay grouped by tab in
 * that order, so a shell's search lists the CLI's commands before slash
 * commands it cannot run. With no query, the entries in their own order.
 */
function searchCommands(entries: readonly CommandDoc[] | null | undefined, query: string, options?: { tab?: string | null; limit?: number; tabs?: readonly CatalogTab['id'][] | null }): CommandDoc[] {
  const { tab = null, limit = Infinity, tabs = null } = options || {};
  const list = (entries || []).filter((e) => !tab || tabOf(e) === tab);
  const q = bare(textOf(query || '').trim());
  if (!q) return list.slice(0, limit);
  const group = (entry: CommandDoc): number => {
    if (!tabs) return 0;
    const at = tabs.indexOf(tabOf(entry));
    return at < 0 ? tabs.length : at;
  };
  return list
    .map((entry, index) => ({ entry, index, rank: score(entry, q), group: group(entry) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.group - b.group || a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map((r) => r.entry);
}

/** The characters a catalog's prompt commands start with: `/`, and `$` (Codex skills) or `@` (OpenCode skills). */
function sigilsOf(catalog: Pick<CommandCatalog, 'entries' | 'target'> | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const e of (catalog && catalog.entries) || []) if (PROMPT_KINDS.has(e.kind) && e.command) out.add(e.command.charAt(0));
  return out;
}

const SIGILS: readonly ('/' | '$' | '@')[] = ['/', '$', '@'];

/**
 * The command being typed when the text is only `/comp`, `$dep` or `@rev`
 * (no space yet): { sigil, query }. Null otherwise, in a plain terminal, and
 * for a character the catalog's commands do not start with (`@` is a file
 * mention for Claude Code and Codex). Without a catalog, any of the three.
 */
function typedCommand(text: string, catalog?: Pick<CommandCatalog, 'entries' | 'target'> | null): { sigil: '/' | '$' | '@'; query: string } | null {
  const m = /^([/$@])(\S*)$/.exec(textOf(text || ''));
  const sigil = m && SIGILS.find((known) => known === m[1]);
  if (!m || !sigil) return null;
  if (catalog && (catalog.target !== 'agent' || !sigilsOf(catalog).has(sigil))) return null;
  return { sigil, query: m[0].slice(1) };
}

/**
 * The commands that complete what is typed at the start of a prompt, best
 * first, by name only (a description match is no completion). All the
 * commands with that first character while only it is typed.
 */
function suggestionsFor(catalog: Pick<CommandCatalog, 'entries' | 'target'> | null | undefined, text: string, options?: { limit?: number }): CommandDoc[] {
  const { limit = 6 } = options || {};
  const typed = typedCommand(text, catalog);
  if (!typed || !catalog) return [];
  const list = catalog.entries.filter((e) => PROMPT_KINDS.has(e.kind) && e.command && e.command[0] === typed.sigil);
  const q = bare(typed.query);
  if (!q) return list.slice(0, limit);
  return list
    .map((entry, index) => ({ entry, index, rank: score(entry, q) }))
    .filter((r) => r.rank >= 0 && r.rank <= 3)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map((r) => r.entry);
}

/** An agent of the user that a session may call, as a `@slug` of the Chat's box names it. */
export type MentionAgent = { slug: string; name: string; role: string };

// The mention being typed at the end: `@`, or `@rev` after a space. A path (@src/x, @a.md) is none.
const TYPED_MENTION = /(?:^|\s)@([a-z0-9-]*)$/i;
// A mention in a text: `@slug` alone, never a part of a path or of an address.
const MENTIONS = /(?<![^\s(])@([a-z0-9-]+)(?![\w/\\-]|\.\w)/gi;

/** What is typed of a mention at the end of the text, without its `@`; null when none is. */
function typedMention(text: string): string | null {
  return TYPED_MENTION.exec(text || '')?.[1] ?? null;
}

/** The agents that complete the mention, as entries of the list: those whose slug or name starts with it. */
function mentionSuggestions(agents: readonly MentionAgent[], text: string, cli: CatalogCli): CommandDoc[] {
  const query = typedMention(text);
  if (query === null) return [];
  const starts = (value: string): boolean => fold(value).startsWith(fold(query));
  return agents.filter(({ slug, name }) => starts(slug) || starts(name)).map(({ slug, name, role }) => ({ id: `axiboard-agent:${slug}`, cli, kind: 'custom', command: `@${slug}`, name: slug, description: `Axiboard agent: ${role || name}`, source: 'config' }));
}

/** The draft with the mention being typed completed by `command` (`@slug`) and a space. */
function applyMention(draft: string, command: string): string {
  return draft.replace(/@[a-z0-9-]*$/i, () => `${command} `);
}

/** A message that names agents, with a line that asks the CLI to call them; as it is when it names none. */
function withAgentRequests(text: string, slugs: readonly string[]): string {
  const named = [...(text || '').matchAll(MENTIONS)].map((match) => fold(match[1]));
  const asked = [...new Set(named)].filter((slug) => slugs.includes(slug));
  if (!asked.length) return text;
  const list = asked.map((slug) => `"${slug}"`).join(' and ');
  return `${text}\n(Ask the Axiboard agent ${list} with the ask_agent tool, passing what it needs to answer.)`;
}

/** Text without control characters: nothing picked from the catalog can press a key. */
function cleanText(text: string): string {
  // eslint-disable-next-line no-control-regex -- the control characters are what is looked for: one would press a key in the session
  return textOf(text || '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
}

/** A name read from the user's files, when it is a plain one (letters, digits, `:._/-`). */
function safeName(name: unknown): string | null {
  return typeof name === 'string' && /^\w[\w:./-]*$/.test(name) ? name : null;
}

/** A pick that is no command of the prompt: in a shell a command of the CLI joins the line, anything else is copied. */
function shellInsertion(entry: CommandDoc, target: CommandCatalog['target']): CommandInsertion {
  // In a shell: `claude -p `, `codex exec ` or a flag to add to the line.
  if (target === 'terminal' && (entry.kind === 'flag' || entry.command.split(/\s+/)[0] === entry.cli)) {
    return { mode: 'insert', text: cleanText(`${entry.command} `) };
  }
  return { mode: 'copy', text: cleanText(entry.example || entry.command) };
}

/**
 * What a pick does: `insert` types the text into the session, `copy` puts
 * it on the clipboard; null for an entry that is only read (a shortcut).
 * In a CLI's session a command of the CLI itself (`claude mcp list`, a
 * flag) would be a chat message, so it is copied; in a plain terminal a
 * slash command means nothing, so it is copied too.
 */
function insertionFor(entry: CommandDoc | null | undefined, options?: { target?: CommandCatalog['target'] }): CommandInsertion | null {
  const { target = 'agent' } = options || {};
  if (!entry || entry.kind === 'shortcut') return null;
  if (PROMPT_KINDS.has(entry.kind)) {
    const text = cleanText(`${entry.command} `);
    return { mode: target === 'agent' ? 'insert' : 'copy', text };
  }
  return shellInsertion(entry, target);
}

/** Why the session's state keeps a command from running now, or null when it does not. */
function busyReason(state: CatalogSessionState): string | null {
  if (state === 'attention') return 'The CLI is waiting for your answer.';
  return BUSY.has(state) ? 'The CLI is working: insert it, it runs after the current turn.' : null;
}

/**
 * Whether Run (the text, then Enter) is offered for an entry: a command of
 * the prompt that needs no argument, in a CLI's session that is idle.
 * `{ ok, reason }`, the reason saying why not.
 */
function canRun(entry: Pick<CommandDoc, 'kind' | 'argsRequired' | 'inputArgs'> | null | undefined, options?: { target?: CommandCatalog['target']; state?: CatalogSessionState }): { ok: boolean; reason?: string } {
  const { target = 'agent', state = 'idle' } = options || {};
  if (!entry || !PROMPT_KINDS.has(entry.kind) || target !== 'agent') return { ok: false, reason: 'Only commands typed at the prompt can run.' };
  if (entry.argsRequired) return { ok: false, reason: `Needs ${entry.inputArgs || 'an argument'}: insert it and add the rest.` };
  const reason = busyReason(state);
  return reason ? { ok: false, reason } : { ok: true };
}

const CONFIRM: Partial<Record<CommandFlag, string>> = {
  endsSession: 'It ends the session in this terminal.',
  replacesConversation: 'It replaces the conversation on screen.',
  account: 'It signs you in or out.',
  writesFiles: 'It writes files in the project or your setup.',
};

/** The question to ask before running an entry, or null when it can run as it is. */
function needsConfirm(entry: CommandDoc | null | undefined): string | null {
  if (!entry) return null;
  for (const flag of entry.flags || []) {
    if (CONFIRM[flag]) return `Run ${entry.command}? ${CONFIRM[flag]}`;
  }
  return null;
}

/**
 * A line about the session for a pick: while the CLI waits for an answer
 * what is typed goes to its question, while it works a command waits for
 * the turn to end (a few run at once). Null when there is nothing to say.
 */
function stateNotice(entry: Pick<CommandDoc, 'kind' | 'flags'> | null | undefined, state: CatalogSessionState): string | null {
  if (state === 'attention') return 'The CLI is waiting for your answer: what you insert goes to its question.';
  if (BUSY.has(state) && entry && PROMPT_KINDS.has(entry.kind)) {
    return (entry.flags || []).includes('runsWhileBusy') ? 'Runs at once, while the CLI works.' : 'Runs after the current turn.';
  }
  return null;
}

/**
 * A chat draft with a picked command in front: a command already leading
 * the draft is replaced, the rest of the draft becomes the arguments.
 */
function applyToDraft(draft: string, text: string): string {
  const pick = cleanText(text);
  // A command's name only: a path (/etc/hosts) or $HOME/x at the start is part of the message.
  const rest = textOf(draft || '').replace(/^\s*[/$][\w:.-]*(?!\S)\s*/, '');
  return rest ? `${pick.trimEnd()} ${rest}` : pick;
}

/** A shell line with a picked command or flag at its end, a space between. */
function appendToLine(line: string, text: string): string {
  const pick = cleanText(text);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one space at the end, with nothing repeated
  const before = textOf(line || '');
  if (!before.trim()) return pick;
  return /\s$/.test(before) ? `${before}${pick}` : `${before} ${pick}`;
}

/** The first three numbers of `v` with a dot between one and the next. */
function parseVersion(v: unknown): [number, number, number] | null {
  // Each run of digits and dots is looked at once, so the time grows with the text's length only.
  for (const run of textOf(v || '').match(/[\d.]+/g) ?? []) {
    const parts = run.split('.');
    const at = parts.findIndex((part, i) => part && parts[i + 1] && parts[i + 2]);
    if (at >= 0) return [Number(parts[at]), Number(parts[at + 1]), Number(parts[at + 2])];
  }
  return null;
}

/** Is version `a` at least `b`? Null when either cannot be read. */
function versionAtLeast(a: string | null | undefined, b: string | null | undefined): boolean | null {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  return (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) >= 0;
}

/** 'ok', 'newer' (the CLI in the session is older than the entry needs) or 'unknown'. */
function availability(entry: CommandDoc | null | undefined, version: string | null | undefined): 'ok' | 'newer' | 'unknown' {
  if (!entry || !entry.requires) return 'ok';
  const ok = versionAtLeast(version, entry.requires);
  if (ok === null) return 'unknown';
  return ok ? 'ok' : 'newer';
}

const SOURCE_LABELS: Partial<Record<CommandSource, string>> = { project: 'Project', user: 'User', plugin: 'Plugin', config: 'Config' };

// The badge of each flag, in the order they are shown.
const FLAG_BADGES: readonly [CommandFlag, CommandBadge['id'], string][] = [
  ['endsSession', 'danger', 'Ends the session'],
  ['replacesConversation', 'danger', 'New conversation'],
  ['account', 'danger', 'Account'],
  ['writesFiles', 'danger', 'Writes files'],
  ['opensMenu', 'menu', 'Opens a menu'],
  ['runsTask', 'task', 'Runs a task'],
];

/** Where an entry comes from: bundled with the CLI, or added by a user, a project or a plugin. */
function originBadges(entry: CommandDoc): CommandBadge[] {
  const out: CommandBadge[] = [];
  if (entry.bundled === 'skill') out.push({ id: 'bundled', label: 'Bundled skill' });
  if (entry.bundled === 'workflow') out.push({ id: 'bundled', label: 'Workflow' });
  const source = SOURCE_LABELS[entry.source];
  if (source) out.push({ id: 'source', label: entry.origin ? `${source}: ${entry.origin}` : source });
  return out;
}

/** What an entry does; what is bundled with the CLI needs no word on the task it runs. */
function flagBadges(entry: CommandDoc): CommandBadge[] {
  const flags = entry.flags || [];
  return FLAG_BADGES.filter(([flag]) => flags.includes(flag) && !(flag === 'runsTask' && entry.bundled)).map(([, id, label]) => ({ id, label }));
}

function versionBadges(entry: CommandDoc, version: string | null | undefined): CommandBadge[] {
  if (!entry.requires) return [];
  const newer = availability(entry, version) === 'newer';
  return [{ id: newer ? 'newer' : 'requires', label: `${newer ? 'Needs' : 'Since'} v${entry.requires}` }];
}

/** Short labels for an entry, for its row and its details. */
function badgesOf(entry: CommandDoc | null | undefined, version?: string | null): CommandBadge[] {
  if (!entry) return [];
  return [...originBadges(entry), ...flagBadges(entry), ...versionBadges(entry, version)];
}

/** The CLI's name for people. */
function cliLabel(cli: string): string {
  return CLI_LABELS[cli] || cli || 'CLI';
}

/** How often a skill or command of the user's was used, and when last. */
export type SkillUse = { count: number; lastUsedAt?: number };

/** "3 days ago", of a time in milliseconds. */
function timeAgo(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  const hours = Math.floor(minutes / 60);
  let [count, unit] = [minutes, 'minute'];
  if (hours >= 24) [count, unit] = [Math.floor(hours / 24), 'day'];
  else if (hours) [count, unit] = [hours, 'hour'];
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

/** The line of one of the user's own skills or commands. */
function usageText(used: SkillUse | undefined, now: number): string {
  if (!used) return 'Not tracked';
  if (!used.count) return 'Not used';
  const times = `Used ${used.count} time${used.count === 1 ? '' : 's'}`;
  return used.lastUsedAt ? `${times} · last ${timeAgo(used.lastUsedAt, now)}` : times;
}

export { typedMention, mentionSuggestions, applyMention, withAgentRequests, timeAgo, usageText, TABS, tabOf, tabsFor, searchCommands, typedCommand, suggestionsFor, insertionFor, canRun, needsConfirm, stateNotice, applyToDraft, appendToLine, versionAtLeast, availability, badgesOf, cleanText, safeName, cliLabel };
