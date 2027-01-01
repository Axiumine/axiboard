// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The model of the JSON reader: the tree a .json or .jsonc file is shown as, by the desktop's viewer and by Axiboard
// Server. It keeps what JSON.parse loses and a reader should show: key order, repeated keys, and exact numbers, taken
// from the file's own text because the parsed value is rounded. .jsonc allows comments and trailing commas; .json
// stays strict. The parser is jsonc-parser, VS Code's, which the caller gives: this folder has no packages of its own.
//
// Shared with Axiboard Server: no DOM, no Node.
import { isRecord } from './is-record';

// jsonc-parser recurses once per level and overflows the stack on very deep
// input, so deeper than this is reported as an error before it parses.
const MAX_DEPTH = 512;
/** The top level opens its containers only while there are few of them. */
const AUTO_OPEN_CHILDREN = 20;
/** A container shows this many children when it opens, and this many more each time they are asked for. */
const PAGE_SIZE = 500;

// jsonc-parser's error codes, in words.
const MESSAGES: Record<string, string> = {
  InvalidSymbol: 'Unexpected character',
  InvalidNumberFormat: 'Invalid number',
  PropertyNameExpected: 'Expected a property name in double quotes',
  ValueExpected: 'Expected a value',
  ColonExpected: "Expected ':' after the property name",
  CommaExpected: "Expected ','",
  CloseBraceExpected: "Expected '}'",
  CloseBracketExpected: "Expected ']'",
  EndOfFileExpected: 'Unexpected content after the end of the JSON value',
  InvalidCommentToken: 'Comments are not allowed in .json (they are in .jsonc)',
  UnexpectedEndOfComment: 'Unterminated comment',
  UnexpectedEndOfString: 'Unterminated string',
  UnexpectedEndOfNumber: 'Invalid number',
  InvalidUnicode: 'Invalid \\u escape',
  InvalidEscapeCharacter: 'Invalid escape',
  InvalidCharacter: 'Unescaped control character in a string',
};

/** The reader's own shape of a JSON value. */
type JsonReaderNode = { type: 'object'; entries: { key: string; value: JsonReaderNode }[] } | { type: 'array'; items: JsonReaderNode[] } | { type: 'number'; text: string } | { type: 'string'; value: string } | { type: 'boolean'; value: boolean } | { type: 'null' };

type JsonContainer = Extract<JsonReaderNode, { type: 'object' | 'array' }>;

interface JsonParseOptions {
  comments?: boolean;
}

type JsonParseResult = { ok: true; root: JsonReaderNode } | { ok: false; message: string; offset: number; line: number; column: number };

/** A node of jsonc-parser's tree. */
interface ParsedNode {
  readonly type: string;
  readonly offset: number;
  readonly length: number;
  readonly children?: ParsedNode[] | undefined;
  readonly value?: unknown;
}

/** What the reader asks of jsonc-parser. */
interface JsonParser {
  createScanner(text: string, ignoreTrivia: boolean): { scan(): number; getTokenOffset(): number };
  parseTree(text: string, errors: { error: number; offset: number; length: number }[], options: { disallowComments: boolean; allowTrailingComma: boolean; allowEmptyContent: boolean }): ParsedNode | undefined;
  printParseErrorCode(code: number): string;
}

/** One child of an open container, as it is shown. */
interface JsonChild {
  readonly node: JsonReaderNode;
  /** The key, or the index in an array. */
  readonly name: string | number;
  readonly index: boolean;
  /** The key is in the object more than once. */
  readonly duplicate: boolean;
  /** Names the node among all of the tree, to keep it open. */
  readonly path: string;
}

/** Offset where nesting first passes MAX_DEPTH, or -1. The scanner does not recurse. */
function tooDeepAt(parser: JsonParser, text: string): number {
  // jsonc-parser's SyntaxKind is a const enum: read its values off the module object.
  const kinds: unknown = Reflect.get(parser, 'SyntaxKind');
  if (!isRecord(kinds)) return -1;
  const scanner = parser.createScanner(text, true);
  let depth = 0;
  for (let token = scanner.scan(); token !== kinds['EOF']; token = scanner.scan()) {
    if (token === kinds['OpenBraceToken'] || token === kinds['OpenBracketToken']) {
      if (++depth > MAX_DEPTH) return scanner.getTokenOffset();
    } else if (token === kinds['CloseBraceToken'] || token === kinds['CloseBracketToken']) {
      depth--;
    }
  }
  return -1;
}

/** The key (0) or the value (1) of a property node. */
function propertyPart(property: ParsedNode, at: number): ParsedNode {
  const part = property.children?.[at];
  if (!part) throw new Error('Missing part of a property');
  return part;
}

/** jsonc-parser's nodes into the reader's own shape. Only called on a tree without errors. */
function convert(node: ParsedNode, text: string): JsonReaderNode {
  switch (node.type) {
    case 'object':
      return {
        type: 'object',
        entries: (node.children || []).map((property) => ({
          key: String(propertyPart(property, 0).value),
          value: convert(propertyPart(property, 1), text),
        })),
      };
    case 'array':
      return { type: 'array', items: (node.children || []).map((child) => convert(child, text)) };
    case 'number':
      return { type: 'number', text: text.slice(node.offset, node.offset + node.length) };
    case 'string':
      return { type: 'string', value: String(node.value) };
    case 'boolean':
      return { type: 'boolean', value: Boolean(node.value) };
    default:
      return { type: 'null' };
  }
}

/** 1-based line and column of an offset, counted the way the editor counts. */
function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let k = 0; k < offset && k < text.length; k++) {
    if (text.charCodeAt(k) === 10) {
      line++;
      lineStart = k + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

/**
 * { ok: true, root } or { ok: false, message, offset, line, column }.
 * comments: true reads JSONC (comments and trailing commas allowed).
 */
function readJson(parser: JsonParser, source: string, { comments = false }: JsonParseOptions = {}): JsonParseResult {
  // A byte order mark is not JSON, but editors write one; read past it and
  // keep reported positions in terms of the file as the editor shows it.
  const skip = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const body = skip ? source.slice(1) : source;
  const fail = (message: string, offset: number): JsonParseResult => ({ ok: false, message, offset: offset + skip, ...lineColumn(source, offset + skip) });

  const deep = tooDeepAt(parser, body);
  if (deep >= 0) return fail(`Nested more than ${MAX_DEPTH} levels, too deep to show`, deep);
  const errors: { error: number; offset: number; length: number }[] = [];
  const tree = parser.parseTree(body, errors, { disallowComments: !comments, allowTrailingComma: comments, allowEmptyContent: false });
  const [first] = errors;
  if (first) {
    const code = parser.printParseErrorCode(first.error);
    return fail(MESSAGES[code] || code, first.offset);
  }
  if (!tree) return fail('Expected a value', 0);
  return { ok: true, root: convert(tree, body) };
}

/** How many children a node has: 0 for a value with nothing to open. */
function childCount(node: JsonReaderNode): number {
  if (node.type === 'object') return node.entries.length;
  if (node.type === 'array') return node.items.length;
  return 0;
}

/** A value with nothing to open, as it is written. */
function scalarText(node: JsonReaderNode): string {
  if (node.type === 'string') return JSON.stringify(node.value);
  if (node.type === 'number') return node.text;
  if (node.type === 'boolean') return String(node.value);
  return 'null';
}

/** What the `count` children of a container are called. */
function nounOf(type: 'object' | 'array', count: number): string {
  if (type === 'object') return count === 1 ? 'key' : 'keys';
  return count === 1 ? 'item' : 'items';
}

type ObjectNode = Extract<JsonReaderNode, { type: 'object' }>;

/** The first `shown` entries of an object, a key that is in the object more than once marked wherever it comes. */
function objectChildren(node: ObjectNode, path: string, shown: number): JsonChild[] {
  const totals = new Map<string, number>();
  for (const entry of node.entries) totals.set(entry.key, (totals.get(entry.key) || 0) + 1);
  const seen = new Map<string, number>();
  return node.entries.slice(0, shown).map((entry) => {
    const nth = seen.get(entry.key) || 0;
    seen.set(entry.key, nth + 1);
    // encodeURIComponent never emits '#', so a duplicate's marker cannot
    // collide with another key's name.
    const marker = nth ? `#${nth}` : '';
    return { node: entry.value, name: entry.key, index: false, duplicate: Number(totals.get(entry.key)) > 1, path: `${path}/${encodeURIComponent(entry.key)}${marker}` };
  });
}

/** The first `shown` children of a container whose own path is `path`. */
function childrenOf(node: JsonContainer, path: string, shown: number): JsonChild[] {
  if (node.type === 'object') return objectChildren(node, path, shown);
  return node.items.slice(0, shown).map((item, index) => ({ node: item, name: index, index: true, duplicate: false, path: `${path}/${index}` }));
}

export type { JsonReaderNode, JsonContainer, JsonParseOptions, JsonParseResult, JsonChild };
export { AUTO_OPEN_CHILDREN, PAGE_SIZE, lineColumn, readJson, childCount, scalarText, nounOf, childrenOf };
