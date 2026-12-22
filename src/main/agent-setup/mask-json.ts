// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of an agent setup, as one entry for each value: its path
// without the places in lists, so that an insertion does not move all the rest,
// and the value only where it is one of the few that are safe to show.
import * as jsonc from 'jsonc-parser';
import { fieldOf } from '../../common/unknown-values';
import type { SetupEntry } from './compare';
import { cut, hostOf, lineCounter, maskName, maskText, HIDDEN } from './mask';
import type { Hash } from './mask';

const NOT_SHOWN = '(hidden)';
/** Under these names a value is never shown, whatever its own name. */
const SECRET_PARTS = new Set(['env', 'environment', 'headers', 'http_headers', 'env_http_headers', 'oauth']);
const COMMANDS = new Set(['command', 'args']);
const TEXTS = new Set(['apiKeyHelper', 'type', 'matcher']);
/** An option after which comes its secret, as far as the name of the option says. */
const SECRET_OPTION = /^(?:-[Hpu]|--?[\w-]*(?:token|secret|pass|pwd|key|auth|cred|header|cookie|user)[\w-]*)$/i;

interface Leaf {
  path: string[];
  node: jsonc.Node;
  /** It names a plugin. */
  plugin: boolean;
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

function leavesOf(node: jsonc.Node, path: string[]): Leaf[] {
  if (node.type === 'object') {
    return propertiesOf(node).flatMap(([key, value]) => {
      if (path.length === 0 && key === 'plugin') return value.type === 'array' ? childrenOf(value).flatMap(pluginLeaves) : pluginLeaves(value);
      return leavesOf(value, [...path, key]);
    });
  }
  // A command and its arguments are one value: their order matters.
  if (node.type === 'array' && !COMMANDS.has(path.at(-1) ?? '')) return childrenOf(node).flatMap(item => leavesOf(item, path));
  return [{ path, node, plugin: false }];
}

/** The arguments of a command as one line; what follows an option that takes a secret is hidden. */
function commandText(items: readonly unknown[]): string {
  const words = items.map((item, i) => {
    if (typeof item !== 'string') return NOT_SHOWN;
    const before = items[i - 1];
    if (typeof before === 'string' && SECRET_OPTION.test(before)) return HIDDEN;
    const word = maskText(item);
    return /\s/.test(word) ? `"${word}"` : word;
  });
  return maskText(words.join(' '));
}

function shownValue({ path, node, plugin }: Leaf): string {
  const value: unknown = jsonc.getNodeValue(node);
  // Only a text is ever marked as a plugin's name.
  if (plugin) return maskText(String(value));
  if (path[0] === 'plugin' || path.some(part => SECRET_PARTS.has(part.toLowerCase()))) return NOT_SHOWN;
  const name = path.at(-1) ?? '';
  if (COMMANDS.has(name) && Array.isArray(value)) return commandText(value);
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
    h: hash(JSON.stringify([leaf.path, jsonc.getNodeValue(leaf.node)])),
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
