// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking a folder's graph (knowledge.ts): the read-only tools, the comparison of two graphs, CBM's prompts and
// the folder's architecture decision record.

import path from 'node:path';
import { fieldsIn, isList, isWhole } from '../common/unknown-values';
import { deps } from './knowledge-state';
import { changed, requireFolder } from './knowledge-folders';
import { knownName } from './knowledge-names';
import { textOf } from './knowledge-text';
import type { AdrOpts, CompareOpts, Dict, PromptArgs } from './knowledge-types';

// The tools a folder can be asked anything of: none of them writes.
export const READ_TOOLS = new Set<string>([
  'search_graph', 'search_code', 'trace_path', 'get_code_snippet', 'get_file_outline',
  'get_graph_schema', 'get_architecture', 'query_graph', 'detect_changes', 'index_status',
  'check_index_coverage',
]);
// Arguments the module sets itself; anything the caller passes for them is dropped.
const OWNED_ARGS = new Set<string>(['project', 'repo_path', 'base_project', 'target_project', 'format', 'name']);
// Arguments that name a file of the folder: relative to it, never out of it.
const PATH_ARGS = new Set<string>(['file_path', 'path', 'paths']);
// Cypher clauses that change a graph. CBM's query_graph is read-only; this keeps it so whatever its version.
const CYPHER_WRITE = /(^|[^.\w$])(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|FOREACH|LOAD|CALL)\b/i;
const ARGS_MAX_BYTES = 64 * 1024;
// CBM trims answers to 3,200 tokens by default, a budget for a model's context.
// The app shows lists, not prompts: it asks for room unless the caller sets one.
const OUTPUT_TOKENS = 120000;
const ADR_MAX_BYTES = 8000;
const ADR_MODES = new Set<unknown>(['outline', 'get', 'update', 'set_sections']);
const PROMPTS = new Set<unknown>(['explore_codebase', 'review_change_impact']);

function checkRelPath(value: unknown): void {
  if (typeof value !== 'string' || !value || value.length > 1000 || value.includes('\0')) throw new Error('A file must be a path in the folder');
  if (path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.split(/[\\/]+/).includes('..')) throw new Error('A file must be a path in the folder');
}

/** The Cypher without its strings and comments, where a write clause would show. */
function cypherCode(text: unknown): string {
  return String(text)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`/g, "''");
}

export function readOnlyCypher(text: unknown): boolean {
  return !CYPHER_WRITE.test(cypherCode(text));
}

/** The caller's arguments without the ones the module sets, their paths checked. */
function ownArgs(args: object): Dict {
  const out: Dict = {};
  for (const [key, value] of Object.entries(fieldsIn(args))) {
    if (OWNED_ARGS.has(key)) continue;
    if (PATH_ARGS.has(key) && value != null) {
      if (isList(value)) value.forEach(checkRelPath);
      else checkRelPath(value);
    }
    out[key] = value;
  }
  return out;
}

function cleanArgs(args: unknown, tool: string | null = null): Dict {
  if (args == null) return {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new Error('Arguments must be an object');
  const out = ownArgs(args);
  if (tool === 'query_graph' && out.query != null && !readOnlyCypher(out.query)) {
    throw new Error('Only reading queries: the graph is changed by indexing, not from here');
  }
  if (Buffer.byteLength(JSON.stringify(out)) > ARGS_MAX_BYTES) throw new Error('The request is too large');
  return out;
}

/** Ask one of the read-only tools about a folder of the project. */
export async function query(projectId: string, folderPath: string, tool: string, args?: unknown) {
  requireFolder(projectId, folderPath);
  if (!READ_TOOLS.has(tool)) throw new Error(`Unknown tool: ${textOf(tool).slice(0, 60)}`);
  const name = knownName(projectId, folderPath);
  return deps.client.call(tool, { max_output_tokens: OUTPUT_TOKENS, ...cleanArgs(args, tool), project: name });
}

/** compare_graphs between two folders of the project (a worktree and its main checkout, two branches). */
export async function compare(projectId: string, baseFolder: string, targetFolder: string, opts: CompareOpts = {}) {
  requireFolder(projectId, baseFolder);
  requireFolder(projectId, targetFolder);
  const args: Dict = {};
  if (isWhole(opts.limit)) args.limit = Math.max(1, Math.min(1000, opts.limit));
  if (isWhole(opts.scan_limit)) args.scan_limit = Math.max(1, Math.min(10_000_000, opts.scan_limit));
  return deps.client.call('compare_graphs', { ...args, base_project: knownName(projectId, baseFolder), target_project: knownName(projectId, targetFolder) });
}

/** The text of one of CBM's prompts, for a session the user starts from the tab. */
export async function prompt(projectId: string, folderPath: string, promptName: string, args: PromptArgs = {}) {
  requireFolder(projectId, folderPath);
  if (!PROMPTS.has(promptName)) throw new Error('Unknown prompt');
  const a: PromptArgs = fieldsIn(args);
  const out: Dict = { project: knownName(projectId, folderPath) };
  if (promptName === 'explore_codebase') out.question = textOf(a.question || '').slice(0, 2000) || 'Give me an overview of this codebase.';
  else {
    out.change = textOf(a.change || '').slice(0, 2000) || 'the uncommitted changes';
    if (a.base_branch) out.base_branch = textOf(a.base_branch).slice(0, 200);
  }
  return { ok: true, text: await deps.client.prompt(promptName, out) };
}

function cleanSections(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Sections must map a heading to its text');
  const out: Record<string, string> = {};
  for (const [heading, body] of Object.entries(fieldsIn(value))) {
    if (typeof body !== 'string') throw new Error('A section\'s text must be a string');
    out[heading.slice(0, 200)] = body;
  }
  return out;
}

/** The record's new text, within what it may hold. */
function recordText(content: unknown): string {
  if (typeof content !== 'string') throw new Error('The decision record\'s text is missing');
  if (Buffer.byteLength(content) > ADR_MAX_BYTES) throw new Error(`A decision record holds at most ${ADR_MAX_BYTES} bytes`);
  return content;
}

/** The folder's architecture decision record (kept in CBM's index, not in the repository). */
export async function adr(projectId: string, folderPath: string, opts: AdrOpts = {}) {
  requireFolder(projectId, folderPath);
  const o: AdrOpts = fieldsIn(opts);
  const mode = ADR_MODES.has(o.mode) ? o.mode : 'outline';
  const args: Dict = { project: knownName(projectId, folderPath), mode };
  if (isWhole(o.section_limit)) args.section_limit = Math.max(1, Math.min(500, o.section_limit));
  if (isWhole(o.section_offset)) args.section_offset = Math.max(0, o.section_offset);
  if (mode === 'update') args.content = recordText(o.content);
  if (mode === 'set_sections') args.section_updates = cleanSections(o.section_updates);
  const result = await deps.client.call('manage_adr', args);
  if (mode === 'update' || mode === 'set_sections') changed(projectId, folderPath, 'adr');
  return result;
}
