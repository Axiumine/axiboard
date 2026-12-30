// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code's built-in commands for the command catalog, read from its
// documentation in Markdown:
//
//   commands.md          the slash commands, bundled skills and workflows
//   cli-reference.md     the `claude` commands and flags
//   interactive-mode.md  the TUI's keyboard shortcuts
//
// parseDocs() turns the pages into catalog entries (see
// shared/command-catalog.d.ts for their shape). Descriptions keep
// only their first sentences, with a link to the page: the catalog points to
// the documentation, it does not copy it.

import { findTable, tables, codeSpans, inlineText, sentences, firstSentences, slug, compact, entryProblems, freeId, runAt, type MarkdownTable } from './markdown';
import type { CommandEntry, CommandFlags, SourceSpec, Pages } from './types';
import { present } from '../../../common/present';

const CLI = 'claude';
const DOCS = 'https://code.claude.com/docs/en';

export const SOURCES: SourceSpec[] = [
  { id: 'commands', url: `${DOCS}/commands.md` },
  { id: 'cli-reference', url: `${DOCS}/cli-reference.md` },
  { id: 'interactive-mode', url: `${DOCS}/interactive-mode.md` },
];

// What the docs do not say in a form a program can read. Names are slash
// commands without their "/", aliases included; a test checks that each one
// is in the docs, so a renamed command is noticed.
export const COMMAND_FLAGS: CommandFlags = {
  // The session in the terminal ends or leaves it.
  endsSession: ['exit', 'background', 'restart', 'stop'],
  // The conversation on screen is replaced by another one.
  replacesConversation: ['clear', 'resume', 'branch', 'teleport', 'rewind'],
  // Signs in or out.
  account: ['login', 'logout'],
  // Writes files in the project or the user's setup.
  writesFiles: ['init', 'terminal-setup', 'install-github-app', 'install-slack-app'],
  // Opens a picker or a dialog in the terminal: from the phone's chat it is
  // seen in the terminal tab.
  opensMenu: ['model', 'config', 'mcp', 'resume', 'rewind', 'permissions', 'agents', 'hooks', 'memory', 'theme', 'plugin', 'skills', 'help', 'ide', 'keybindings', 'output-style', 'privacy-settings', 'statusline', 'tasks', 'usage', 'status', 'export', 'diff', 'login'],
  // Runs at once while Claude is working, instead of after the turn.
  runsWhileBusy: ['status', 'tasks', 'usage', 'fast', 'bug'],
};

/** The commands named in COMMAND_FLAGS, for the test that checks them. */
export function flaggedNames(): string[] {
  return [...new Set(Object.values(COMMAND_FLAGS).flat())];
}

function flagsFor(names: string[]): string[] {
  const out: string[] = [];
  for (const [flag, list] of Object.entries(COMMAND_FLAGS)) {
    if (names.some((n) => list.includes(n))) out.push(flag);
  }
  return out;
}

const VERSION = /^Requires Claude Code v(\d+\.\d+\.\d+) or later\.?$/;

/** The version a whole entry needs: a sentence of its own, "Requires Claude Code vX or later". */
export function requiresOf(text: string): string | undefined {
  for (const s of sentences(text)) {
    const m = VERSION.exec(s);
    if (m) return m[1];
  }
  return undefined;
}

/** Strip balanced bracket groups ([…], (…)) to see what is left at the top level. */
function topLevel(args: string | undefined): string {
  let out = '';
  let depth = 0;
  for (const ch of args || '') {
    if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    else if (!depth) out += ch;
  }
  return out;
}

/** Whether a "<placeholder>" stands in the text: a "<", at least one character that is no ">", and a ">". */
function holdsPlaceholder(text: string): boolean {
  return text
    .split('>')
    .slice(0, -1)
    .some((before) => before.slice(0, -1).includes('<'));
}

/** A required argument is a <placeholder> or a "quoted" one outside any [optional] group. */
export const needsArgs = (args: string | undefined): boolean => {
  const text = topLevel(args);
  return holdsPlaceholder(text) || text.indexOf('"') !== text.lastIndexOf('"');
};

/**
 * A signature split into the words that are typed as they are and the
 * arguments: "/design consent" is all words, "/add-dir <path>" is "/add-dir"
 * and "<path>", "claude -p \"query\"" is "claude -p" and "\"query\"".
 */
export function splitSignature(signature: string | undefined): { command: string; args: string } {
  const tokens = (signature || '').trim().split(/\s+/).filter(Boolean);
  const words: string[] = [];
  for (const token of tokens) {
    if (/^[<["'(]/.test(token) || token.includes('|')) break;
    words.push(token);
  }
  return { command: words.join(' '), args: tokens.slice(words.length).join(' ') };
}

/** A list of code spans in prose: what starts it, one of its items, and what may stand between two. */
interface SpanList {
  start: RegExp;
  item: RegExp;
  join: RegExp;
}

const OPTIONS: SpanList = { start: /\(options:\s*|Options:\s*|Accepts\s+/g, item: /`[^`]+`/y, join: /\s*,\s*or\s+|\s*,\s*|\s+(?:or|and)\s+/y };
const ALIASES: SpanList = { start: /(?:^|[.;]\s+)(?:Alias(?:es)?|Also available as)(?:\s*:\s+|\s+)/g, item: /`\/[^`]+`/y, join: /\s*,\s*|\s+or\s+|\s+and\s+/y };

/** The first such list of a prose, as it is written; '' when it has none. */
function listIn(text: string, { start, item, join }: SpanList): string {
  for (const found of text.matchAll(start)) {
    const list = runAt(text, found.index + found[0].length, item, join);
    if (list) return list;
  }
  return '';
}

/** Values listed in the prose: "(options: `a`, `b`)", "Options: `a`, `b`, or `c`", "Accepts `a`, `b`…". */
export function valuesFromProse(md: string | undefined): string[] | undefined {
  const values = codeSpans(listIn(md || '', OPTIONS)).filter((v) => /^[\w.:-]+$/.test(v));
  return values.length > 1 ? values : undefined;
}

/** Values written in the signature itself: "[on|off]", "[classic|fullscreen]". */
function valuesFromArgs(args: string | undefined): string[] | undefined {
  const text = (args || '').trim();
  if (!text.startsWith('[') || !text.endsWith(']')) return undefined;
  const values = text.slice(1, -1).split('|');
  return values.length > 1 && values.every((v) => /^[\w-]+$/.test(v)) ? values : undefined;
}

const MARKER = /^\*\*\[(Skill|Workflow)]\([^)]*\)\.?\*\*\.?\s*/;

/** An alias with a row of its own (`/review`, alias of `/code-review`) is listed as that row only. */
function dropListedAliases(entries: CommandEntry[]): void {
  const rows = new Set(entries.map((e) => e.name));
  for (const e of entries) {
    if (!e.aliases) continue;
    e.aliases = e.aliases.filter((a) => !rows.has(a));
    if (!e.aliases.length) delete e.aliases;
  }
}

/** What a row of the commands table says of the commands its first cell names. */
interface Purpose {
  md: string;
  marker: RegExpExecArray | null;
  aliases: string[];
  text: string;
}

function purposeOf(cell: string): Purpose {
  const marker = MARKER.exec(cell);
  const md = marker ? cell.slice(marker[0].length) : cell;
  const aliases = codeSpans(listIn(md, ALIASES)).map((a) => a.replace(/^\//, ''));
  return { md, marker, aliases, text: inlineText(md) };
}

/** The entry of one signature of a row; null for one with no command. */
function slashEntry(signature: string, { md, marker, aliases, text }: Purpose): CommandEntry | null {
  const { command, args } = splitSignature(signature);
  if (!command) return null;
  const name = command.slice(1);
  const first = present(name.split(' ')[0], 'the first word of the name');
  const flags = flagsFor([first, ...aliases]);
  if (marker) flags.push('runsTask');
  return compact({
    id: `${CLI}:slash:${slug(name)}`,
    cli: CLI,
    kind: 'slash',
    command,
    name,
    aliases: name.includes(' ') ? [] : aliases,
    inputArgs: args,
    argsRequired: needsArgs(args) || undefined,
    acceptedValues: valuesFromProse(md) || valuesFromArgs(args),
    description: firstSentences(text, 2),
    bundled: marker ? present(marker[1], 'the kind of the marker').toLowerCase() : undefined,
    requires: requiresOf(text),
    flags,
    source: 'official-docs',
    docUrl: `${DOCS}/commands#all-commands`,
  });
}

/** The slash commands of commands.md ("All commands"), each with its aliases, flags and version. */
export function parseCommands(md: string | undefined): CommandEntry[] {
  const table = findTable(md, ['Command', 'Purpose']);
  if (!table) return [];
  const out: CommandEntry[] = [];
  for (const [cell, purposeMd = ''] of table.rows) {
    const purpose = purposeOf(purposeMd);
    // A cell can hold several commands: `/design consent`, `/design revoke`.
    for (const signature of codeSpans(cell).filter((s) => s.startsWith('/'))) {
      const entry = slashEntry(signature, purpose);
      if (entry) out.push(entry);
    }
  }
  dropListedAliases(out);
  return out;
}

/** The `claude` commands of the "Command" table of cli-reference.md. */
function cliCommands(md: string | undefined): CommandEntry[] {
  const out: CommandEntry[] = [];
  const commands = findTable(md, ['Command', 'Description', 'Example']);
  for (const [cell, descMd = '', exampleMd = ''] of commands ? commands.rows : []) {
    const signature = codeSpans(cell)[0];
    if (!signature) continue;
    // `cat file | claude -p "query"` is a whole shell line, not a command and its arguments.
    const { command, args } = signature.startsWith(`${CLI} `) || signature === CLI ? splitSignature(signature) : { command: signature, args: '' };
    out.push(
      compact({
        id: `${CLI}:cli:${slug(signature)}`,
        cli: CLI,
        kind: 'cli',
        command,
        name: signature,
        inputArgs: args,
        argsRequired: needsArgs(args) || undefined,
        description: firstSentences(inlineText(descMd), 2),
        example: codeSpans(exampleMd)[0],
        requires: requiresOf(inlineText(descMd)),
        source: 'official-docs',
        docUrl: `${DOCS}/cli-reference#cli-commands`,
      }),
    );
  }
  return out;
}

/** One row of a flag table; null for one with no flag, a removed flag, or one met already. */
function flagRow(row: string[], heading: string | undefined, seen: Set<unknown>): CommandEntry | null {
  const [cell, descMd = '', exampleMd = ''] = row;
  const spans = codeSpans(cell).filter((s) => s.startsWith('-'));
  if (!spans.length) return null;
  const text = inlineText(descMd);
  if (/^Removed in v/.test(text)) return null;
  const parts = present(spans[0], 'the signature of the flag').split(/\s+/);
  const flag = present(parts[0], 'the flag');
  if (seen.has(flag)) return null;
  seen.add(flag);
  return compact({
    id: `${CLI}:flag:${slug(flag)}`,
    cli: CLI,
    kind: 'flag',
    command: flag,
    name: flag,
    aliases: spans.slice(1).map((s) => present(s.split(/\s+/)[0], 'the alias of the flag')),
    inputArgs: parts.slice(1).join(' '),
    acceptedValues: valuesFromProse(descMd),
    description: firstSentences(text, 2),
    example: codeSpans(exampleMd)[0],
    requires: requiresOf(text),
    group: heading === 'System prompt flags' ? 'System prompt flags' : undefined,
    source: 'official-docs',
    docUrl: `${DOCS}/cli-reference#${slug(heading || 'cli-flags')}`,
  });
}

/** The `claude` flags of the "Flag" tables of cli-reference.md. */
function cliFlags(md: string | undefined): CommandEntry[] {
  const out: CommandEntry[] = [];
  // "CLI flags", then "System prompt flags", which repeats a few of them with
  // more detail: the first one met is kept.
  const flagTables = tables(md).filter((t) => t.headers[0] === 'Flag' && t.headers.length >= 3);
  const seen = new Set();
  for (const table of flagTables) {
    const heading = table.headings[table.headings.length - 1];
    for (const row of table.rows) {
      const entry = flagRow(row, heading, seen);
      if (entry) out.push(entry);
    }
  }
  return out;
}

/** The `claude` commands and flags of cli-reference.md. */
export function parseCliReference(md: string | undefined): CommandEntry[] {
  return [...cliCommands(md), ...cliFlags(md)];
}

/** The columns of a shortcut table that are read; null for a table with no "Shortcut" one. */
function shortcutColumns(headers: string[]): { at: number; descAt: number; notesAt: number | undefined } | null {
  const at = headers.indexOf('Shortcut');
  if (at < 0) return null;
  const descAt = headers.indexOf(headers.includes('Description') ? 'Description' : 'Method');
  const notesAt = ['Context', 'Notes'].map((h) => headers.indexOf(h)).find((i) => i >= 0);
  return { at, descAt, notesAt };
}

/** Adds the shortcuts of one table; `seen` holds the ids already given. */
function takeShortcuts(table: MarkdownTable, seen: Set<string>, out: CommandEntry[]): void {
  const columns = shortcutColumns(table.headers);
  if (!columns) return;
  const { at, descAt, notesAt } = columns;
  const group = table.headings[table.headings.length - 1];
  for (const row of table.rows) {
    const keys = inlineText(row[at]);
    if (!keys) continue;
    const id = freeId(`${CLI}:shortcut:${slug(group)}:${slug(keys)}`, seen);
    seen.add(id);
    out.push(
      compact({
        id,
        cli: CLI,
        kind: 'shortcut',
        command: keys,
        name: keys,
        description: firstSentences(inlineText(row[descAt]), 2),
        outputBehavior: notesAt === undefined ? undefined : firstSentences(inlineText(row[notesAt]), 2),
        group,
        source: 'official-docs',
        docUrl: `${DOCS}/interactive-mode#${slug(group)}`,
      }),
    );
  }
}

/** The keyboard shortcuts of interactive-mode.md ("Keyboard shortcuts"), by section. */
export function parseShortcuts(md: string | undefined): CommandEntry[] {
  const out: CommandEntry[] = [];
  const seen = new Set<string>();
  for (const table of tables(md)) {
    if (table.headings.includes('Keyboard shortcuts')) takeShortcuts(table, seen, out);
  }
  return out;
}

/** Every entry of the docs, from `{ [source id]: markdown }`. */
export function parseDocs(pages: Pages): CommandEntry[] {
  return [...parseCommands(pages.commands), ...parseCliReference(pages['cli-reference']), ...parseShortcuts(pages['interactive-mode'])];
}

/**
 * What is wrong with the entries read from the docs, as messages; empty when
 * they look like the docs as we know them. A page whose layout changed gives
 * far fewer entries, and its result is not used.
 */
export function sanity(entries: CommandEntry[]): string[] {
  return entryProblems(entries, [
    ['slash', 80, ['clear', 'compact', 'help', 'model', 'exit']],
    ['cli', 15, ['claude', 'claude -p "query"']],
    ['flag', 40, ['--print', '--model', '--output-format', '--permission-mode']],
    ['shortcut', 10, []],
  ]);
}

export { CLI as id };
