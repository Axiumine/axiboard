// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// JSON reader: a collapsible tree for .json and .jsonc files, shown by the
// viewer's Preview button next to the editor. The model of the tree is in
// shared/src/json-reader.ts, which Axiboard Server shows too; parsing is
// jsonc-parser, VS Code's parser (already used for tasks.json).
//
// Children are built when a node is first opened, so a large file costs only
// what is on screen (JsonReaderTree.tsx, React).
import * as jsoncModule from 'jsonc-parser';
import { createElement } from 'react';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { JsonReaderTree } from './JsonReaderTree';
import { textIfAny } from '../../../common/unknown-values';
import { lineColumn, readJson } from '../../../../shared/src/json-reader';
import type { JsonParseOptions, JsonParseResult, JsonReaderNode } from '../../../../shared/src/json-reader';

export { lineColumn } from '../../../../shared/src/json-reader';
export type { JsonReaderNode } from '../../../../shared/src/json-reader';

/** The jsonc-parser package (the pages' jsonc-parser-bundle.js until R24, window.JsoncParser until R23g). */
function jsonc(): typeof jsoncModule {
  return jsoncModule;
}

/** Which nodes are expanded; pass the same object back on a re-render to keep them. */
export interface JsonReaderState {
  open: Set<string> | null;
}

/**
 * { ok: true, root } or { ok: false, message, offset, line, column }.
 * comments: true reads JSONC (comments and trailing commas allowed).
 */
export function parseJsonForReader(text: unknown, options: JsonParseOptions = {}): JsonParseResult {
  return readJson(jsonc(), textIfAny(text), options);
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
