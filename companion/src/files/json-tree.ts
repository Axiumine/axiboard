// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A JSON file as a tree to open and close, with the desktop's rules (src/renderer/views/viewer/json-reader.ts): the keys in
// their order, the ones written twice too, and the numbers as the file writes them. Comments are for .jsonc alone.
import { createScanner, parseTree, printParseErrorCode, SyntaxKind, type Node, type ParseError } from 'jsonc-parser';

export type JsonRow = {
  /** The place of the value: the positions of its parents and its own, with a slash before each. */
  id: string;
  depth: number;
  /** Its key, or its place in a list; null for the whole file. */
  name: string | null;
  /** What it says, or how much is in it. */
  text: string;
  kind: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  /** Whether what is in it shows; null when nothing is. */
  isOpen: boolean | null;
};
export type JsonRead = { ok: true; root: Node; text: string } | { ok: false; message: string; line: number };

/** The parser goes one call down for each level: deeper than this it is not read. */
const MAX_DEPTH = 512;

function isTooDeep(text: string): boolean {
  const scanner = createScanner(text, true);
  let depth = 0;
  for (let token = scanner.scan(); token !== SyntaxKind.EOF; token = scanner.scan()) {
    if (token === SyntaxKind.OpenBraceToken || token === SyntaxKind.OpenBracketToken) depth++;
    else if (token === SyntaxKind.CloseBraceToken || token === SyntaxKind.CloseBracketToken) depth--;
    if (depth > MAX_DEPTH) return true;
  }
  return false;
}

/** `PropertyNameExpected` as words. */
const wordsOf = (code: string): string =>
  code
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/^./, (first) => first.toUpperCase());

/** The file read, or where it stops being JSON. */
export function readJson(text: string, { comments = false }: { comments?: boolean } = {}): JsonRead {
  const source = text.replace(/^\uFEFF/, '');
  if (!source.trim()) return { ok: false, message: 'The file is empty', line: 1 };
  if (isTooDeep(source)) return { ok: false, message: `It has more than ${MAX_DEPTH} levels`, line: 1 };
  const errors: ParseError[] = [];
  const root = parseTree(source, errors, { disallowComments: !comments, allowTrailingComma: comments });
  const [first] = errors;
  if (root && !first) return { ok: true, root, text: source };
  return { ok: false, message: first ? wordsOf(printParseErrorCode(first.error)) : 'No value', line: source.slice(0, first?.offset ?? 0).split('\n').length };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function said(node: Node, text: string): string {
  const size = node.children?.length ?? 0;
  if (node.type === 'object') return count(size, 'key', 'keys');
  if (node.type === 'array') return count(size, 'item', 'items');
  // As the file writes it: a large number loses its last digits once it is one.
  return node.type === 'number' ? text.slice(node.offset, node.offset + node.length) : node.type === 'string' ? String(node.value) : node.type === 'boolean' ? String(node.value) : 'null';
}

const isBranch = (node: Node): boolean => (node.type === 'object' || node.type === 'array') && !!node.children?.length;

/** The rows in sight while the values of `open` are open. */
export function jsonRows({ root, text }: Extract<JsonRead, { ok: true }>, open: ReadonlySet<string>): JsonRow[] {
  const rows: JsonRow[] = [];
  const add = (node: Node, name: string | null, id: string, depth: number) => {
    const isOpen = isBranch(node) ? open.has(id) : null;
    rows.push({ id, depth, name, text: said(node, text), kind: node.type as JsonRow['kind'], isOpen });
    if (!isOpen) return;
    node.children!.forEach((child, i) => {
      const [key, value] = child.type === 'property' ? child.children! : [null, child];
      add(value!, key ? String(key.value) : String(i), `${id}/${i}`, depth + 1);
    });
  };
  add(root, null, '', 0);
  return rows;
}
