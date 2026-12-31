// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's built-in commands for the command catalog (OpenCode 2, the
// version harnesses/opencode.js runs).
//
// OpenCode's docs name only a few slash commands; the TUI declares each one
// as a command of its keymap with a `slash` name ({ name: "session.new",
// title: "New session", slash: { name: "new" } }). Those declarations are
// read from the TUI's source in anomalyco/opencode at the release's tag, in
// the files that hold them (found for v2.4.1; sanity() notices when a
// release moves them). The docs give the rest:
//
//   cli/keybinds.md   the keys of every keymap command (a slash command's key,
//                     and the Shortcuts tab)
//   cli/commands.md   the `opencode` subcommands

import { tables, inlineText, codeSpans, firstSentences, slug, compact, entryProblems, closingBrace } from './markdown';
import type { CommandEntry, CommandFlags, SourceSpec, Pages } from './types';
import { present } from '../../../common/present';

/** A slash command declared in a TUI file. */
interface Declaration {
  id: string | undefined;
  title: string | undefined;
  description: string | undefined;
  category: string | undefined;
  name: string;
  aliases: string[];
  args: boolean;
}

/** A keybind of the docs. */
interface Keybind {
  keys: string;
  description: string;
  group: string | undefined;
}

const CLI = 'opencode';
const DOCS = 'https://opencode.ai/docs';
const SOURCE = 'https://raw.githubusercontent.com/anomalyco/opencode/{tag}/packages/tui/src';

// The TUI files that declare slash commands.
export const TUI_FILES: Record<string, string> = {
  'tui-app': 'app.tsx',
  'tui-prompt': 'component/prompt/index.tsx',
  'tui-session-frame': 'component/session-frame.tsx',
  'tui-btw': 'feature-plugins/prompt/btw.tsx',
  'tui-diff-viewer': 'feature-plugins/system/diff-viewer.tsx',
  'tui-plugins': 'feature-plugins/system/plugins.tsx',
  'tui-stats': 'feature-plugins/system/stats.tsx',
  'tui-session': 'routes/session/index.tsx',
};

export const SOURCES: SourceSpec[] = [...Object.entries(TUI_FILES).map(([id, file]) => ({ id, url: `${SOURCE}/${file}` })), { id: 'keybinds', url: `${DOCS}/cli/keybinds.md` }, { id: 'cli-commands', url: `${DOCS}/cli/commands.md` }];

/** The git tag of an OpenCode release. */
export const tagFor = (version: string): string => `v${version}`;
/** The latest OpenCode 2 release, for the build script (no OpenCode needed). */
export const VERSION_COMMAND: string[] = ['npm', 'view', '@opencode/cli', 'version'];

export const COMMAND_FLAGS: CommandFlags = {
  endsSession: ['exit'],
  replacesConversation: ['new', 'clear', 'sessions', 'fork', 'undo', 'open'],
  account: ['connect'],
  opensMenu: ['sessions', 'open', 'models', 'agents', 'mcps', 'variants', 'speed', 'connect', 'settings', 'status', 'themes', 'help', 'skills', 'worktrees', 'timeline', 'plugins', 'stats', 'diff', 'usage'],
};

export function flaggedNames(): string[] {
  return [...new Set(Object.values(COMMAND_FLAGS).flat())];
}

/** The quotes a brace may stand in: strings and template literals are stepped over. */
const QUOTES = '"\'`';

/** The `{` that opens the object around `at`, or -1. Strings are not skipped going backwards: braces in titles are rare. */
function opening(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    const ch = text[i];
    if (ch === '}') depth++;
    else if (ch === '{') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

/** What follows a field's colon: its quoted value. */
const QUOTED = /\s*(["'`])((?:(?!\1)[^\\]|\\.)*)\1/y;

/** The quoted value of the first field `key` of `text` that has one. */
const str = (text: string, key: string): string | undefined => {
  const label = `${key}:`;
  for (let at = text.indexOf(label); at >= 0; at = text.indexOf(label, at + 1)) {
    // A field starts the text, or follows a space, a comma or a brace.
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested, with nothing repeated
    if (at > 0 && !/[\s,{]/.test(text.charAt(at - 1))) continue;
    QUOTED.lastIndex = at + label.length;
    const m = QUOTED.exec(text);
    if (m) return present(m[2], 'the quoted value').replace(/\\(.)/g, '$1');
  }
  return undefined;
};

/** `owner` with its nested objects, calls and lists taken out; itself when nothing is left. */
function topFields(owner: string): string {
  let flat = '';
  let depth = 0;
  for (const ch of owner) {
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (!depth) flat += ch;
  }
  return flat || owner;
}

/** The command's own fields: the object around `at` with the slash part taken out; '' when there is none. */
function ownerOf(text: string, at: number, slash: string): string {
  const start = opening(text, at);
  const end = start < 0 ? -1 : closingBrace(text, start, QUOTES);
  return end < 0 ? '' : text.slice(start + 1, end).replace(slash, '');
}

/** The names in the `aliases` list of a slash part. */
function aliasesIn(slash: string): string[] {
  const list = /aliases:\s*\[([^\]]*)]/.exec(slash);
  const quoted = (list ? present(list[1], 'the list of the aliases') : '').match(/["'][^"']+["']/g) || [];
  return quoted.map((a) => a.slice(1, -1));
}

/** The command whose `slash:` stands at `at`; null when its braces never close, or it has no name. */
function declarationAt(text: string, at: number): Declaration | null {
  const open = text.indexOf('{', at);
  const close = closingBrace(text, open, QUOTES);
  if (close < 0) return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one repetition, of spaces, which cannot match the word after it
  const slash = text.slice(open, close + 1);
  const name = str(slash, 'name');
  if (!name) return null;
  const aliases = aliasesIn(slash);
  const owner = ownerOf(text, at, slash);
  // The nested bodies aside: a field of the command comes before one of an object in it.
  const flat = topFields(owner);
  return {
    id: str(flat, 'name'),
    title: str(flat, 'title') || str(owner, 'title'),
    description: str(flat, 'description') || str(owner, 'description'),
    category: str(flat, 'category') || str(owner, 'category'),
    name,
    aliases,
    args: /arguments:\s*true/.test(slash),
  };
}

/** The slash commands declared in a TUI file: { id, title, description, category, name, aliases, args }. */
export function parseDeclarations(source: string | undefined): Declaration[] {
  const text = source || '';
  const out: Declaration[] = [];
  for (const m of text.matchAll(/\bslash:\s*\{/g)) {
    const declaration = declarationAt(text, m.index);
    if (declaration) out.push(declaration);
  }
  return out;
}

/** The name a cell holds: its first code span, or its text. */
const nameIn = (cell: string | undefined): string => codeSpans(cell)[0] || inlineText(cell);

/** Every keybind of the docs: command id → { keys, description, group }. */
export function parseKeybinds(md: string | undefined): Map<string, Keybind> {
  const out = new Map<string, Keybind>();
  for (const table of tables(md)) {
    if (table.headers[0] !== 'ID' || table.headers[1] !== 'Default') continue;
    const group = table.headings[table.headings.length - 1];
    for (const [idCell, keysCell = '', descCell = ''] of table.rows) {
      const id = nameIn(idCell);
      const keys = nameIn(keysCell);
      if (!id || out.has(id)) continue;
      out.set(id, { keys, description: inlineText(descCell), group });
    }
  }
  return out;
}

/** "ctrl+c,<leader>q" as people read it: "Ctrl+C, Leader+Q" (the leader is Ctrl+X unless changed). */
export function showKeys(keys: string | undefined): string {
  return (keys || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) =>
      k
        .replace(/<leader>\s*/g, 'leader+')
        .split('+')
        .filter(Boolean)
        .map((p) => (p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)))
        .join('+'),
    )
    .join(', ');
}

const humanize = (id: string | undefined): string => {
  const last = (id || '').split('.').filter(Boolean).join(' ');
  return last ? last.charAt(0).toUpperCase() + last.slice(1) : '';
};

/** "Key: …." for a command the docs give a key; nothing for another. */
function keyNote(id: string | undefined, keybinds: Map<string, Keybind>): string | undefined {
  const bound = id ? keybinds.get(id) : undefined;
  return bound && bound.keys && bound.keys !== 'none' ? `Key: ${showKeys(bound.keys)}.` : undefined;
}

function slashEntry(d: Declaration, keybinds: Map<string, Keybind>): CommandEntry {
  const flags = Object.entries(COMMAND_FLAGS)
    .filter(([, list]) => list.includes(d.name))
    .map(([flag]) => flag);
  const title = d.title || humanize(d.id) || d.name;
  return compact({
    id: `${CLI}:slash:${slug(d.name)}`,
    cli: CLI,
    kind: 'slash',
    command: `/${d.name}`,
    name: d.name,
    aliases: d.aliases,
    inputArgs: d.args ? '[args]' : undefined,
    description: firstSentences(d.description ? `${title}: ${d.description}.` : `${title}.`, 2),
    outputBehavior: keyNote(d.id, keybinds),
    group: d.category,
    flags,
    source: 'cli-source',
    docUrl: `${DOCS}/cli/tui#commands`,
  });
}

function parseSlashCommands(pages: Pages, keybinds: Map<string, Keybind>): CommandEntry[] {
  const out: CommandEntry[] = [];
  const seen = new Set<string>();
  for (const id of Object.keys(TUI_FILES)) {
    for (const d of parseDeclarations(pages[id])) {
      if (seen.has(d.name)) continue;
      seen.add(d.name);
      out.push(slashEntry(d, keybinds));
    }
  }
  return out;
}

function parseShortcuts(keybinds: Map<string, Keybind>): CommandEntry[] {
  const out: CommandEntry[] = [];
  for (const [id, k] of keybinds) {
    if (!k.keys || k.keys === 'none' || id === 'leader') continue;
    out.push({
      id: `${CLI}:shortcut:${slug(id)}`,
      cli: CLI,
      kind: 'shortcut',
      command: showKeys(k.keys),
      name: id,
      description: firstSentences(k.description || humanize(id), 2),
      group: k.group,
      source: 'official-docs',
      docUrl: `${DOCS}/cli/keybinds`,
    });
  }
  return out;
}

/** The `opencode` command that a line of a code block shows after its "$". */
const exampleIn = (line: string): string | undefined => /^\$\s+(opencode\s.*)$/.exec(line.trim())?.[1];

/** What a section says, up to the next one: its first line of text and its first example of the command. */
function sectionOf(lines: string[]): { text: string; example: string | undefined } {
  let text = '';
  let example: string | undefined;
  let fence = false;
  for (const line of lines) {
    if (/^##\s/.test(line)) break;
    if (/^\s*```/.test(line)) fence = !fence;
    else if (fence) example ||= exampleIn(line);
    else if (!text && line.trim() && !line.startsWith('#')) text = inlineText(line);
  }
  return { text, example };
}

/** `## name` sections of cli/commands.md: `opencode name`, its first sentence, its first example. */
export function parseCliCommands(md: string | undefined): CommandEntry[] {
  const out: CommandEntry[] = [];
  const lines = (md || '').split(/\r?\n/);
  for (const [i, title] of lines.entries()) {
    const name = /^##\s+([a-z][\w-]*)\s*$/.exec(title)?.[1];
    if (name === undefined) continue;
    const { text, example } = sectionOf(lines.slice(i + 1));
    out.push(
      compact({
        id: `${CLI}:cli:${slug(name)}`,
        cli: CLI,
        kind: 'cli',
        command: `${CLI} ${name}`,
        name: `${CLI} ${name}`,
        description: firstSentences(text || `${CLI} ${name}`, 2),
        example,
        source: 'official-docs',
        docUrl: `${DOCS}/cli/commands#${slug(name)}`,
      }),
    );
  }
  return out;
}

export function parseDocs(pages: Pages): CommandEntry[] {
  const keybinds = parseKeybinds(pages.keybinds);
  return [...parseSlashCommands(pages, keybinds), ...parseCliCommands(pages['cli-commands']), ...parseShortcuts(keybinds)];
}

export function sanity(entries: CommandEntry[]): string[] {
  return entryProblems(entries, [
    // A release that moved a declaration to a file not listed in TUI_FILES loses it here.
    ['slash', 25, ['new', 'sessions', 'models', 'agents', 'exit', 'undo', 'redo', 'compact', 'help']],
    ['cli', 10, ['opencode run', 'opencode session', 'opencode mcp']],
    ['shortcut', 30, []],
  ]);
}

export { CLI as id };
