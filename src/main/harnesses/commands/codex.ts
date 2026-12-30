// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Codex's built-in commands for the command catalog.
//
//   slash-commands      codex-rs/tui/src/slash_command.rs in openai/codex, at
//                       the release's tag: the slash commands of that very
//                       version, in the popup's order, with their aliases,
//                       descriptions, and which take arguments or run while
//                       Codex works
//   developer-commands  the documentation page (learn.chatgpt.com), for the
//                       longer description of a slash command and the TUI's
//                       shortcuts
//   completion          `codex completion fish`: the `codex` subcommands and
//                       flags with their values. The docs page draws them
//                       from data the Markdown does not carry. Run at build
//                       time only (scripts/build-command-catalog.mjs); the
//                       refresh while the app runs keeps the ones it has.

import { findTable, codeSpans, inlineText, firstSentences, slug, compact, entryProblems } from './markdown';
import type { CliPart, CommandEntry, CommandFlags, Pages, SourceSpec } from './types';
import { present } from '../../../common/present';

/** A variant of `enum SlashCommand`: its name as typed and its aliases. */
interface SlashVariant {
  variant: string;
  name: string;
  aliases: string[];
}

/** The options of one `complete …` command of a fish script. */
interface CompleteSpec {
  condition?: string | undefined;
  short?: string | undefined;
  long?: string | undefined;
  old?: string | undefined;
  description?: string | undefined;
  args?: string | undefined;
  requiresValue?: boolean;
}

const CLI = 'codex';
const DOCS_PAGE = 'https://learn.chatgpt.com/docs/developer-commands';

export const SOURCES: SourceSpec[] = [
  { id: 'slash-commands', url: 'https://raw.githubusercontent.com/openai/codex/{tag}/codex-rs/tui/src/slash_command.rs' },
  { id: 'developer-commands', url: `${DOCS_PAGE}.md?surface=cli` },
  { id: 'completion', run: ['codex', 'completion', 'fish'], buildOnly: true },
];

/** The git tag of a Codex release. */
export const tagFor = (version: string): string => `rust-v${version}`;
/** How the build script learns the version of the codex it runs ("codex-cli 0.167.0"). */
export const VERSION_COMMAND: string[] = ['codex', '--version'];

export const COMMAND_FLAGS: CommandFlags = {
  endsSession: ['exit', 'quit', 'logout'],
  replacesConversation: ['new', 'clear', 'resume', 'fork', 'delete', 'archive'],
  account: ['logout'],
  writesFiles: ['init'],
  opensMenu: ['model', 'permissions', 'resume', 'config', 'theme', 'statusline', 'title', 'skills', 'mcp', 'apps', 'plugins', 'agents', 'experimental', 'memories', 'keymap', 'pets', 'presets', 'hooks', 'status', 'usage'],
};

export function flaggedNames(): string[] {
  return [...new Set(Object.values(COMMAND_FLAGS).flat())];
}

// --- slash_command.rs ---

const kebab = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();

/** The body of a Rust item from its opening brace, braces balanced (strings skipped). */
function block(source: string, from: number): string {
  const open = source.indexOf('{', from);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      for (i++; i < source.length && source[i] !== '"'; i++) if (source[i] === '\\') i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  return '';
}

function fnBody(source: string, name: string): string {
  const at = source.search(new RegExp(`fn\\s+${name}\\s*\\(`));
  return at < 0 ? '' : block(source, at);
}

const variantsIn = (text: string): string[] => [...String(text).matchAll(/SlashCommand::(\w+)/g)].map((m) => present(m[1], 'the name of a variant'));

/**
 * The variants of `enum SlashCommand`, in order, each with the name typed
 * (strum: `to_string`, else the first `serialize`, else kebab-case) and its
 * aliases (the other `serialize` values).
 */
export function parseEnum(source: string): SlashVariant[] {
  const at = source.search(/pub\s+enum\s+SlashCommand\b/);
  if (at < 0) return [];
  const body = block(source, at).replace(/\/\/[^\n]*/g, '');
  const out: SlashVariant[] = [];
  let attrs: string[] = [];
  const re = /#\[strum\(([^)]*)\)]|\b([A-Z]\w*)\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m[1] !== undefined) {
      attrs.push(m[1]);
      continue;
    }
    const variant = present(m[2], 'the variant of the enum');
    const text = attrs.join(',');
    const toString = /to_string\s*=\s*"([^"]+)"/.exec(text);
    const serialize = [...text.matchAll(/serialize\s*=\s*"([^"]+)"/g)].map((s) => present(s[1], 'a serialize value'));
    const name = toString ? present(toString[1], 'the to_string value') : serialize[0] || kebab(variant);
    out.push({ variant, name, aliases: serialize.filter((s) => s !== name) });
    attrs = [];
  }
  return out;
}

/** `match self { A | B => "text", C => { "text" } }` as variant → text. */
function parseDescriptions(source: string): Record<string, string> {
  const body = fnBody(source, 'description');
  const out: Record<string, string> = {};
  const re = /((?:SlashCommand::\w+\s*\|\s*)*SlashCommand::\w+)\s*=>\s*\{?\s*"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) for (const v of variantsIn(present(m[1], 'the variants of an arm'))) out[v] = present(m[2], 'the text of an arm').replace(/\\"/g, '"');
  return out;
}

/** The variants a `matches!(self, …)` function lists. */
function matchesSet(source: string, name: string): Set<string> {
  return new Set(variantsIn(fnBody(source, name)));
}

/** The arms of a `match self { … => true/false }` function, as variant → boolean. */
function boolArms(source: string, name: string): Record<string, boolean> {
  const body = fnBody(source, name);
  const out: Record<string, boolean> = {};
  const re = /((?:SlashCommand::\w+\s*\|\s*)*SlashCommand::\w+)\s*=>\s*(true|false)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) for (const v of variantsIn(present(m[1], 'the variants of an arm'))) out[v] = m[2] === 'true';
  return out;
}

/** The variants `is_visible` shows only in debug builds. */
function debugOnly(source: string): Set<string> {
  const body = fnBody(source, 'is_visible');
  const out = new Set<string>();
  const re = /((?:SlashCommand::\w+\s*\|\s*)*SlashCommand::\w+)\s*=>\s*cfg!\(debug_assertions\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) for (const v of variantsIn(present(m[1], 'the variants of an arm'))) out.add(v);
  return out;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The docs' table of slash commands: name → { purpose, when }. */
function docsCommands(md: string): Record<string, { purpose: string; when: string }> {
  const table = findTable(md, ['Command', 'Purpose', 'When to use it']);
  const out: Record<string, { purpose: string; when: string }> = {};
  for (const [cell, purpose = '', when = ''] of table ? table.rows : []) {
    for (const span of codeSpans(cell)) {
      if (!span.startsWith('/')) continue;
      out[present(span.slice(1).split(/\s+/)[0], 'the name of a command')] = { purpose: inlineText(purpose), when: inlineText(when) };
    }
  }
  return out;
}

export function parseSlashCommands(source: string, docsMd = ''): CommandEntry[] {
  const variants = parseEnum(source);
  const descriptions = parseDescriptions(source);
  const inline = matchesSet(source, 'supports_inline_args');
  const duringTask = boolArms(source, 'available_during_task');
  const hidden = debugOnly(source);
  const docs = docsCommands(docsMd);
  const out: CommandEntry[] = [];
  for (const { variant, name, aliases } of variants) {
    const short = descriptions[variant];
    if (!short || /^DO NOT USE$/i.test(short) || hidden.has(variant)) continue;
    const doc = docs[name] || aliases.map((a) => docs[a]).find(Boolean);
    const flags = Object.entries(COMMAND_FLAGS)
      .filter(([, list]) => list.includes(name))
      .map(([flag]) => flag);
    if (duringTask[variant]) flags.push('runsWhileBusy');
    out.push(
      compact({
        id: `${CLI}:slash:${slug(name)}`,
        cli: CLI,
        kind: 'slash',
        command: `/${name}`,
        name,
        aliases,
        inputArgs: inline.has(variant) ? '[args]' : undefined,
        description: firstSentences(doc && doc.purpose ? doc.purpose : `${capital(short)}.`, 2),
        outputBehavior: doc && doc.when ? firstSentences(doc.when, 2) : undefined,
        flags,
        source: 'cli-source',
        docUrl: `${DOCS_PAGE}#built-in-slash-commands`,
      }),
    );
  }
  return out;
}

// --- The docs page: shortcuts ---

/** The bullets of "Interactive shortcuts": the keys (or the character typed) and what they do. */
export function parseShortcuts(md: string | undefined): CommandEntry[] {
  const lines = String(md || '').split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Interactive shortcuts\s*$/.test(l));
  if (start < 0) return [];
  const out: CommandEntry[] = [];
  for (let i = start + 1, line = lines[i]; line !== undefined && !/^#{1,2}\s/.test(line); line = lines[++i]) {
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (!m) continue;
    const bullet = present(m[1], 'the text of a bullet');
    const kbd = /((?:<kbd>[^<]*<\/kbd>\s*\+?\s*)+)/.exec(bullet);
    let keys = kbd ? inlineText(present(kbd[1], 'the keys of a bullet').replace(/&nbsp;/g, ' ')).replace(/\s*\+\s*/g, '+') : '';
    if (!keys) keys = (codeSpans(bullet)[0] || '').trim();
    if (!keys) continue;
    const text = inlineText(bullet.replace(/&nbsp;/g, ' ')).replace(/\+\s+/g, '+');
    let id = `${CLI}:shortcut:${slug(keys)}`;
    for (let n = 2; out.some((e) => e.id === id); n++) id = `${CLI}:shortcut:${slug(keys)}-${n}`;
    out.push({ id, cli: CLI, kind: 'shortcut', command: keys, name: keys, description: firstSentences(text, 2), group: 'Interactive shortcuts', source: 'official-docs', docUrl: `${DOCS_PAGE}#interactive-shortcuts` });
  }
  return out;
}

// --- `codex completion fish` ---

/** Where a fish script is being read: the commands so far, the words of the one at hand, and the word being built. */
interface FishReader {
  readonly text: string;
  readonly commands: string[][];
  words: string[];
  word: string;
  inWord: boolean;
  quote: string | null;
}

function endWord(reader: FishReader): void {
  if (reader.inWord) reader.words.push(reader.word);
  reader.word = '';
  reader.inWord = false;
}

function endCommand(reader: FishReader): void {
  endWord(reader);
  if (reader.words.length) reader.commands.push(reader.words);
  reader.words = [];
}

/** Reads inside quotes, at `at`; gives how many characters it took (an escape takes the one after it too). */
function readQuoted(reader: FishReader, at: number): number {
  const ch = reader.text.charAt(at);
  const next = reader.text.charAt(at + 1);
  const escaped = reader.quote === "'" ? "'\\" : '"\\$\n';
  if (ch === '\\' && next !== '' && escaped.includes(next)) {
    reader.word += next;
    return 2;
  }
  if (ch === reader.quote) reader.quote = null;
  else reader.word += ch;
  return 1;
}

/** How long a comment is, from its `#` to the end of its line. */
function commentLength(text: string, at: number): number {
  let end = at;
  while (end < text.length && text[end] !== '\n') end++;
  return end - at;
}

/** Reads outside quotes, at `at`; gives how many characters it took. */
function readPlain(reader: FishReader, at: number): number {
  const ch = reader.text.charAt(at);
  if (ch === "'" || ch === '"') {
    reader.quote = ch;
    reader.inWord = true;
  } else if (ch === '#' && !reader.inWord) {
    return commentLength(reader.text, at);
  } else if (ch === '\n') {
    endCommand(reader);
  } else if (ch === ' ' || ch === '\t') {
    endWord(reader);
  } else if (ch === '\\' && reader.text[at + 1] === '\n') {
    return 2;
  } else {
    reader.word += ch;
    reader.inWord = true;
  }
  return 1;
}

/** The `complete …` commands of a fish script, each as its words (quotes and escapes read the fish way). */
export function fishCommands(script: string | undefined): string[][] {
  const reader: FishReader = { text: String(script || ''), commands: [], words: [], word: '', inWord: false, quote: null };
  let at = 0;
  while (at < reader.text.length) at += reader.quote === null ? readPlain(reader, at) : readQuoted(reader, at);
  endCommand(reader);
  return reader.commands.filter((w) => w[0] === 'complete');
}

/** One `complete` command's options: condition, short, long, description, arguments. */
function completeSpec(words: string[]): CompleteSpec {
  const spec: CompleteSpec = {};
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const next = () => words[++i];
    if (w === '-c') next();
    else if (w === '-n') spec.condition = next();
    else if (w === '-s') spec.short = next();
    else if (w === '-l') spec.long = next();
    else if (w === '-o') spec.old = next();
    else if (w === '-d') spec.description = next();
    else if (w === '-a') spec.args = next();
    else if (w === '-r') spec.requiresValue = true;
  }
  return spec;
}

/** The subcommand path a condition applies to: [] at the top, ['mcp'], ['mcp', 'add']. */
export function conditionPath(condition: string | undefined): string[] | null {
  const c = String(condition || '');
  if (/^__fish_codex_needs_command\b/.test(c)) return [];
  const m = /__fish_codex_using_subcommand\s+([\w-]+)/.exec(c);
  if (!m) return null;
  const path = [present(m[1], 'the subcommand of the condition')];
  // "; and __fish_seen_subcommand_from add" (not "; and not …", which only rules the others out).
  const seen = /;\s*and\s+__fish_seen_subcommand_from\s+([\w-]+)/.exec(c);
  if (seen) path.push(present(seen[1], 'the subcommand seen'));
  return path;
}

/** Values a flag takes, from its `-a` list ("read-only\t''\nworkspace-write\t''"); not a function call. */
function flagValues(args: string | undefined): string[] | undefined {
  if (!args || /^\(/.test(args.trim())) return undefined;
  // In fish's double quotes `\t` stays a backslash and a t.
  const values = args
    .split('\n')
    .map((l) => present(l.split(/\\t|\t/)[0], 'the value of a line').trim())
    .filter((v) => /^[\w.:-]+$/.test(v));
  return values.length ? values : undefined;
}

const INTERNAL = /^(internal:|\[experimental]|\[EXPERIMENTAL])/i;

type Spec = CompleteSpec & { path: string[] };

/** The subcommands read so far, and those that add no entry of their own. */
interface Subcommands {
  out: CommandEntry[];
  byDesc: Map<string, CommandEntry>;
  hidden: Set<string>;
  aliases: Set<string>;
}

/** The subcommand a completion names; null for a flag, or one that says nothing of a subcommand. */
function subcommandName(s: Spec): string | null {
  if (s.long || s.short || !s.args || s.path.length > 1) return null;
  // Only top-level subcommands always carry a description; `mcp list` may not.
  if (!s.description && !s.path.length) return null;
  const name = s.args.trim();
  return /^[\w-]+$/.test(name) && name !== 'help' ? name : null;
}

/** `codex help exec` and `codex e resume` repeat what is listed already. */
function isRepeat(s: Spec, { hidden, aliases }: Subcommands): boolean {
  return s.path.length === 1 && s.path.some((top) => hidden.has(top) || aliases.has(top) || top === 'help');
}

function subcommandEntry(s: Spec, full: string[], name: string): CommandEntry {
  const command = `${CLI} ${full.join(' ')}`;
  const description = s.description ? firstSentences(s.description, 2) : `The ${name} command of ${CLI} ${s.path.join(' ')}.`;
  return { id: `${CLI}:cli:${slug(full.join(' '))}`, cli: CLI, kind: 'cli', command, name: command, description, source: 'cli-completion', docUrl: `${DOCS_PAGE}#command-details` };
}

/** One with the description of the one before is its alias (e for exec). */
function takeSubcommand(found: Subcommands, s: Spec, name: string): void {
  const full = [...s.path, name];
  if (INTERNAL.test(s.description || '')) {
    found.hidden.add(full.join(' '));
    return;
  }
  if (isRepeat(s, found)) return;
  const key = `${s.path.join(' ')}\n${s.description}`;
  const first = s.description ? found.byDesc.get(key) : null;
  if (first && name.length < String(first.name.split(' ').pop()).length) {
    first.aliases = [...(first.aliases || []), name];
    if (!s.path.length) found.aliases.add(name);
    return;
  }
  const entry = subcommandEntry(s, full, name);
  found.byDesc.set(key, entry);
  found.out.push(entry);
}

/** Subcommands, top level first. */
function subcommandsOf(specs: Spec[]): Subcommands {
  const found: Subcommands = { out: [], byDesc: new Map(), hidden: new Set(), aliases: new Set() };
  for (const s of specs) {
    const name = subcommandName(s);
    if (name !== null) takeSubcommand(found, s, name);
  }
  return found;
}

/** A global flag, or one of a first-level subcommand that is listed. */
function isListedFlag(s: Spec, { hidden, aliases }: Subcommands): s is Spec & { long: string } {
  if (!s.long || s.path.length > 1 || s.long === 'help' || s.long === 'version') return false;
  const scope = s.path.join(' ');
  return !(scope && (hidden.has(scope) || aliases.has(scope) || scope === 'help'));
}

function flagEntry(s: Spec & { long: string }, scope: string): CommandEntry {
  const flag = `--${s.long}`;
  return compact({
    id: `${CLI}:flag:${scope ? `${slug(scope)}:` : ''}${slug(s.long)}`,
    cli: CLI,
    kind: 'flag',
    command: flag,
    name: flag,
    aliases: s.short ? [`-${s.short}`] : undefined,
    inputArgs: s.requiresValue ? '<value>' : undefined,
    acceptedValues: flagValues(s.args),
    description: firstSentences(s.description || flag, 2),
    group: scope ? `${CLI} ${scope}` : undefined,
    source: 'cli-completion',
    docUrl: `${DOCS_PAGE}#global-flags`,
  });
}

/** Flags: the global ones, then those a first-level subcommand adds. */
function flagsOf(specs: Spec[], subcommands: Subcommands): CommandEntry[] {
  const out: CommandEntry[] = [];
  const global = new Map<string, string | undefined>();
  for (const s of specs) {
    if (!isListedFlag(s, subcommands)) continue;
    const scope = s.path.join(' ');
    const flag = `--${s.long}`;
    if (scope && global.get(flag) === s.description) continue;
    if (!scope) global.set(flag, s.description);
    out.push(flagEntry(s, scope));
  }
  return out;
}

/**
 * The `codex` subcommands (first and second level) and flags (global, and a
 * first-level subcommand's own: not the global ones it repeats) of a fish
 * completion script. Internal and experimental subcommands are left out.
 */
export function parseCompletion(script: string | undefined): CommandEntry[] {
  const specs = fishCommands(script)
    .map(completeSpec)
    .map((s) => ({ ...s, path: conditionPath(s.condition) }))
    .filter((s): s is Spec => s.path !== null);
  const subcommands = subcommandsOf(specs);
  return [...subcommands.out, ...flagsOf(specs, subcommands)];
}

/**
 * Every entry from `{ [source id]: text }`. Without the completion script
 * (the refresh while the app runs), the entries it gave `previous` are kept.
 */
export function parseDocs(pages: Pages, { previous }: { previous?: CliPart | undefined } = {}): CommandEntry[] {
  const completion = typeof pages.completion === 'string' ? parseCompletion(pages.completion) : ((previous && previous.entries) || []).filter((e) => e.source === 'cli-completion');
  return [...parseSlashCommands(present(pages['slash-commands'], 'the page of the slash commands'), pages['developer-commands']), ...completion, ...parseShortcuts(pages['developer-commands'])];
}

export function sanity(entries: CommandEntry[]): string[] {
  return entryProblems(entries, [
    ['slash', 30, ['model', 'compact', 'review', 'exit', 'new']],
    ['cli', 10, ['codex exec', 'codex resume', 'codex mcp']],
    ['flag', 10, ['--model', '--sandbox', '--cd']],
    ['shortcut', 4, []],
  ]);
}

export { CLI as id };
