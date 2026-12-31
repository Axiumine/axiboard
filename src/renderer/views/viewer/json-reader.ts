// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// JSON reader: a collapsible tree for .json and .jsonc files, shown by the
// viewer's Preview button next to the editor.
//
// Parsing is jsonc-parser, VS Code's parser (already used for tasks.json).
// Its tree keeps what JSON.parse loses and a reader should show: key order,
// duplicate keys, and exact numbers, taken from the file's own text because
// the parsed value is rounded. Its errors carry offsets; V8's JSON.parse
// messages often have none. .jsonc allows comments and trailing commas; .json
// stays strict.
//
// Children are built when a node is first opened, so a large file costs only
// what is on screen (JsonReaderTree.tsx, React).
import * as jsoncModule from 'jsonc-parser';
import type { Node as JsoncNode, ParseError } from 'jsonc-parser';
import { createElement } from 'react';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { JsonReaderTree } from './JsonReaderTree';
import { present } from '../../../common/present';
import { fieldsIn, textIfAny } from '../../../common/unknown-values';

/** The jsonc-parser package (the pages' jsonc-parser-bundle.js until R24, window.JsoncParser until R23g). */
function jsonc(): typeof jsoncModule {
  return jsoncModule;
}

// jsonc-parser recurses once per level and overflows the stack on very deep
// input, so deeper than this is reported as an error before it parses.
const MAX_DEPTH = 512;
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
export type JsonReaderNode = { type: 'object'; entries: { key: string; value: JsonReaderNode }[] } | { type: 'array'; items: JsonReaderNode[] } | { type: 'number'; text: string } | { type: 'string'; value: string } | { type: 'boolean'; value: boolean } | { type: 'null' };

export interface JsonParseOptions {
  comments?: boolean;
}

export type JsonParseResult = { ok: true; root: JsonReaderNode } | { ok: false; message: string; offset: number; line: number; column: number };

/** Which nodes are expanded; pass the same object back on a re-render to keep them. */
export interface JsonReaderState {
  open: Set<string> | null;
}

/** Offset where nesting first passes MAX_DEPTH, or -1. The scanner does not recurse. */
function tooDeepAt(text: string): number {
  const parser = jsonc();
  const scanner = parser.createScanner(text, true);
  // jsonc-parser's SyntaxKind is a const enum: read its values off the module object.
  const moduleObject: object = parser;
  const K = fieldsIn(Reflect.get(moduleObject, 'SyntaxKind'));
  let depth = 0;
  for (let token = scanner.scan(); token !== K.EOF; token = scanner.scan()) {
    if (token === K.OpenBraceToken || token === K.OpenBracketToken) {
      if (++depth > MAX_DEPTH) return scanner.getTokenOffset();
    } else if (token === K.CloseBraceToken || token === K.CloseBracketToken) {
      depth--;
    }
  }
  return -1;
}

/** The key (0) or the value (1) of a property node. */
const propertyPart = (property: JsoncNode, at: number): JsoncNode => present(property.children?.[at], 'part of a property');

/** What a node holds (jsonc-parser gives it as any). */
const valueOf = (node: JsoncNode): unknown => Reflect.get(node, 'value');

/** jsonc-parser's nodes into the reader's own shape. Only called on a tree without errors. */
function convert(node: JsoncNode, text: string): JsonReaderNode {
  switch (node.type) {
    case 'object':
      return {
        type: 'object',
        entries: (node.children || []).map((property) => ({
          key: String(valueOf(propertyPart(property, 0))),
          value: convert(propertyPart(property, 1), text),
        })),
      };
    case 'array':
      return { type: 'array', items: (node.children || []).map((child) => convert(child, text)) };
    case 'number':
      return { type: 'number', text: text.slice(node.offset, node.offset + node.length) };
    case 'string':
      return { type: 'string', value: String(valueOf(node)) };
    case 'boolean':
      return { type: 'boolean', value: Boolean(valueOf(node)) };
    default:
      return { type: 'null' };
  }
}

/** 1-based line and column of an offset, counted the way the editor counts. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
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
export function parseJsonForReader(text: unknown, { comments = false }: JsonParseOptions = {}): JsonParseResult {
  const source = textIfAny(text);
  // A byte order mark is not JSON, but editors write one; read past it and
  // keep reported positions in terms of the file as the editor shows it.
  const skip = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const body = skip ? source.slice(1) : source;
  const fail = (message: string, offset: number): JsonParseResult => ({ ok: false, message, offset: offset + skip, ...lineColumn(source, offset + skip) });

  const deep = tooDeepAt(body);
  if (deep >= 0) return fail(`Nested more than ${MAX_DEPTH} levels, too deep to show`, deep);
  const parser = jsonc();
  const errors: ParseError[] = [];
  const tree = parser.parseTree(body, errors, { disallowComments: !comments, allowTrailingComma: comments, allowEmptyContent: false });
  const [first] = errors;
  if (first) {
    const code = parser.printParseErrorCode(first.error);
    return fail(MESSAGES[code] || code, first.offset);
  }
  if (!tree) return fail('Expected a value', 0);
  return { ok: true, root: convert(tree, body) };
}

// ── Tree ──────────────────────────────────────────────────────────

/**
 * Render a parsed tree into container. state.open is the set of expanded
 * node paths; pass the same state object back on a re-render to keep them.
 * The tree is a React root in container: a container emptied by hand since the
 * last call gets a new root, as a fresh tree was appended before.
 */
export function renderTree(container: HTMLElement, tree: JsonReaderNode, state: JsonReaderState): void {
  const firstRender = !state.open;
  if (firstRender) state.open = new Set();
  if (isMounted(container) && !container.hasChildNodes()) unmountIsland(container, { sync: true });
  mountIsland(container, createElement(JsonReaderTree, { tree, state, firstRender }), { sync: true });
}

/** What the legacy script put on window as JsonReader. */
export const JsonReader = { parseJsonForReader, renderTree, lineColumn };
