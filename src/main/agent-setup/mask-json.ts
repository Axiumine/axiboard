// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of an agent setup, as one entry for each value: its path
// without the places in lists, so that an insertion does not move all the rest,
// and the value only where it is one of the few that are safe to show.
import * as jsonc from 'jsonc-parser';
import { fieldOf } from '../../common/unknown-values';
import type { SetupEntry } from './compare';
import { cut, hostOf, lineCounter, maskLiteral, maskName, maskText, HIDDEN } from './mask';
import type { Hash } from './mask';

const NOT_SHOWN = '(hidden)';
/** Under these names a value is never shown, whatever its own name. */
const SECRET_PARTS = new Set(['env', 'environment', 'headers', 'http_headers', 'env_http_headers', 'oauth']);
const COMMANDS = new Set(['command', 'args']);
const TEXTS = new Set(['apiKeyHelper', 'type', 'matcher']);
/** An option after which comes its secret, as far as the name of the option says. */
const SECRET_OPTION = /^(?:-[Hpu]|--?[\w-]*(?:token|secret|pass|pwd|key|auth|cred|header|cookie|user)[\w-]*)$/i;

/** A name in an argument that says what follows it is a secret, up to where that begins. */
const NAMED_VALUE = /(?:pass|pwd|secret|token|key|cred|auth|cookie|signature)[\w.-]{0,40}["']?[ \t]{0,3}(?:=|:(?=[\s"']))[ \t]{0,3}/i;
/** A shell, and the option after which it reads its argument as a script. */
const SHELL = /(?:^|[\\/])(?:(?:ba|z|da|k)?sh|cmd|pwsh|powershell)(?:\.exe)?$/i;
const SCRIPT_OPTION = /^(?:-[a-z]{0,3}c|\/c|-command)$/i;
/** A program that runs what it is given, and the option that comes before the code. */
const INTERPRETERS: ReadonlyArray<[RegExp, RegExp]> = [
  [SHELL, SCRIPT_OPTION],
  [/(?:^|[\\/])(?:node|bun|deno)(?:\.exe)?$/i, /^(?:-e|-p|-pe|--eval|--print|eval)$/],
  [/(?:^|[\\/])python[\d.]*(?:\.exe)?$/i, /^-[A-Za-z]{0,3}c$/],
  [/(?:^|[\\/])(?:ruby|perl)(?:\.exe)?$/i, /^-[a-z]{0,3}[eE]$/],
  [/(?:^|[\\/])php(?:\.exe)?$/i, /^-r$/],
  [/(?:^|[\\/])osascript$/i, /^-e$/],
];
/** What a remote shell runs is every argument of its own. */
const REMOTE = /(?:^|[\\/])ssh(?:\.exe)?$/i;
const EVAL_ATTACHED = /^--(?:eval|print)=/;
/** A file that is run: the options after it are its own. */
const SCRIPT_FILE = /^[^-\s][^\s;=(]*\.\w+$/;
const VARIABLE = /^["']?\$\{?\w+\}?["']?$/;

interface Leaf {
  path: string[];
  node: jsonc.Node;
  /** It names a plugin. */
  plugin: boolean;
  /** The matcher of the group it is in: a hook taken out of its group runs for other tools. */
  group?: unknown;
  /** The command written beside its arguments. */
  program?: unknown;
}

/** What a node of the tree holds, nothing for a plain value. */
const childrenOf = (node: jsonc.Node): jsonc.Node[] => [node.children].flat().filter(child => child !== undefined);

function propertiesOf(node: jsonc.Node): Array<[string, jsonc.Node]> {
  return childrenOf(node).flatMap(property => {
    const [key, ...values] = childrenOf(property);
    return values.map((value): [string, jsonc.Node] => [String(fieldOf(key, 'value')), value]);
  });
}

/** An item of the plugin list: a name, or a pair of a name and its options. */
function pluginLeaves(node: jsonc.Node): Leaf[] {
  const path = ['plugin'];
  if (node.type === 'string') return [{ path, node, plugin: true }];
  if (node.type !== 'array') return leavesOf(node, path);
  return childrenOf(node).flatMap((item, i) => (i === 0 && item.type === 'string' ? [{ path, node: item, plugin: true }] : leavesOf(item, path)));
}

/** The value written under a key, if the object has it. */
function valueOf(properties: ReadonlyArray<[string, jsonc.Node]>, name: string): unknown {
  const found = properties.find(([key]) => key === name);
  return found ? jsonc.getNodeValue(found[1]) : undefined;
}

function leavesOf(node: jsonc.Node, path: string[], around: Pick<Leaf, 'group' | 'program'> = {}): Leaf[] {
  if (node.type === 'object') {
    const properties = propertiesOf(node);
    const inner = { group: valueOf(properties, 'matcher') ?? around.group, program: valueOf(properties, 'command') };
    return properties.flatMap(([key, value]) => {
      if (path.length === 0 && key === 'plugin') return value.type === 'array' ? childrenOf(value).flatMap(pluginLeaves) : pluginLeaves(value);
      return leavesOf(value, [...path, key], inner);
    });
  }
  // A command and its arguments are one value: their order matters.
  if (node.type === 'array' && !COMMANDS.has(path.at(-1) ?? '')) return childrenOf(node).flatMap(item => leavesOf(item, path, around));
  return [{ path, node, plugin: false, ...around }];
}

/** An argument is a text as it stands, not shell: a secret named in it goes on to its end, whatever it holds. */
function maskArgument(argument: string): string {
  const found = NAMED_VALUE.exec(argument);
  if (!found) return argument;
  const from = found.index + found[0].length;
  const value = argument.slice(from);
  return value && !VARIABLE.test(value) ? argument.slice(0, from) + HIDDEN : argument;
}

const matches = (pattern: RegExp, word: unknown): boolean => typeof word === 'string' && pattern.test(word);

/** Whether the word after `words` is code: an interpreter, then the option that takes code. */
function isCode(words: readonly unknown[]): boolean {
  const option = words.at(-1);
  for (const word of words.slice(0, -1).reverse()) {
    const found = INTERPRETERS.find(([program]) => matches(program, word));
    if (found) return matches(found[1], option);
    if (matches(SCRIPT_FILE, word)) return false;
  }
  return false;
}

/** One argument as it may be shown, and whether it is code. */
function argumentOf(item: string, words: readonly unknown[]): { shown: string; code: boolean } {
  if (isCode(words) || matches(EVAL_ATTACHED, item)) return { shown: maskText(item), code: true };
  const before = words.at(-1);
  if (typeof before === 'string' && SECRET_OPTION.test(before)) return { shown: HIDDEN, code: false };
  const code = words.some(word => matches(REMOTE, word));
  return { shown: code ? maskText(item) : maskLiteral(maskArgument(item)), code };
}

const quoted = (word: string): string => (/\s/.test(word) ? `"${word}"` : word);
/** Stands for code while the line is masked: quotes put around code would confuse what reads them. */
const HELD = '\uE000';

/** The arguments of a command as one line; what follows an option that takes a secret is hidden. */
function commandText(items: readonly unknown[], program: unknown): string {
  const held: string[] = [];
  const words = items.map((item, i) => {
    if (typeof item !== 'string') return NOT_SHOWN;
    const { shown, code } = argumentOf(item, [program, ...items.slice(0, i)]);
    if (!code || !/[\s;&|]/.test(shown)) return quoted(shown);
    held.push(quoted(shown));
    return HELD;
  });
  // Once more over the whole line, for a secret that two words make together.
  return maskText(words.join(' ')).replaceAll(HELD, () => String(held.shift()));
}

function shownValue({ path, node, plugin, program }: Leaf): string {
  const value: unknown = jsonc.getNodeValue(node);
  // Only a text is ever marked as a plugin's name.
  if (plugin) return maskText(String(value));
  if (path[0] === 'plugin' || path.some(part => SECRET_PARTS.has(part.toLowerCase()))) return NOT_SHOWN;
  const name = path.at(-1) ?? '';
  if (COMMANDS.has(name) && Array.isArray(value)) return commandText(value, program);
  return typeof value === 'string' ? shownText(name, value) : NOT_SHOWN;
}

function shownText(name: string, value: string): string {
  if (COMMANDS.has(name) || TEXTS.has(name)) return maskText(value);
  const host = name === 'url' ? hostOf(value) : null;
  return host === null ? NOT_SHOWN : maskText(host).replace(/\/…$/, '');
}

function entryOf(leaf: Leaf, lineAt: (offset: number) => number, hash: Hash): SetupEntry {
  const where = leaf.path.map(maskName).join('.') || 'value';
  return {
    h: hash(JSON.stringify([leaf.path, jsonc.getNodeValue(leaf.node), leaf.group])),
    n: lineAt(leaf.node.offset),
    t: cut(`${where}: ${shownValue(leaf)}`),
  };
}

function parsedEntries(content: string, hash: Hash, only: readonly string[] | null): SetupEntry[] | null {
  const errors: jsonc.ParseError[] = [];
  const root = jsonc.parseTree(content, errors, { allowTrailingComma: true });
  if (!root || errors.length) return null;
  const leaves = leavesOf(root, []).filter(({ path }) => only === null || only.includes(path[0] ?? ''));
  const lineAt = lineCounter(content);
  return leaves.map(leaf => entryOf(leaf, lineAt, hash));
}

/** Null when the text cannot be read: nesting deep enough overflows the reader. */
function readEntries(content: string, hash: Hash, only: readonly string[] | null): SetupEntry[] | null {
  try { return parsedEntries(content, hash, only); } catch { return null; }
}

/** The entries of a JSON or JSONC file, of the keys in `only` or of all. One that cannot be read says nothing of what it holds. */
export function jsonEntries(content: string, hash: Hash, only: readonly string[] | null): SetupEntry[] {
  if (!jsonc.stripComments(content).trim()) return [];
  return readEntries(content, hash, only) ?? [{ h: hash(content), n: 1, t: 'not valid JSON' }];
}
