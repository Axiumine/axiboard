// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views read of a folder's code graph: the read-only tools of codebase-memory-mcp, asked through
// the engine as a phone asks them.
import { HUBS_QUERY, hubs } from '@axiboard/shared/knowledge-hubs';
import type { Hub } from '@axiboard/shared/knowledge-hubs';
import { ambiguity, architectureModel, codeResults, compareModel, impactModel, indexGaps, modulesModel, queryTable, searchResults, shortName, snippetModel, testImpactModel, traceSides } from '@axiboard/shared/knowledge-model';
import type { Architecture, CodeResults, Comparison, Impact, IndexGaps, KnowledgeSymbol, Modules, QueryTable, SearchResults, Snippet, TestImpact, TraceSides } from '@axiboard/shared/knowledge-model';
import { impactArgs } from '@axiboard/shared/knowledge-view';
import type { ImpactAsked } from '@axiboard/shared/knowledge-view';
import type { Params } from '@axiboard/shared/remote/contract';
import type { KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

/** A folder of a project, whose graph is asked. */
export interface FolderTarget {
  readonly projectId: string;
  readonly folder: string;
}

export type ReadTool = Params<'knowledge-query'>[2];

export const readStatus = (link: Link, projectId: string): Promise<KnowledgeStatus> => link.request('get-knowledge-status', projectId);

export function query(link: Link, at: FolderTarget, tool: ReadTool, args: object = {}): Promise<unknown> {
  return act(link, 'knowledge-query', at.projectId, at.folder, tool, args);
}

export async function searchSymbols(link: Link, at: FolderTarget, asked: { text: string; meaning: boolean }): Promise<SearchResults> {
  const semantic = asked.meaning ? { semantic_query: [asked.text] } : {};
  return searchResults(await query(link, at, 'search_graph', { query: asked.text, limit: 40, ...semantic }));
}

export async function searchCode(link: Link, at: FolderTarget, text: string): Promise<CodeResults> {
  return codeResults(await query(link, at, 'search_code', { pattern: text, limit: 30 }));
}

export type Traced = { kind: 'choices'; choices: KnowledgeSymbol[] } | { kind: 'sides'; root: string; rootName: string; sides: TraceSides };

/** Who calls a function and what it calls, three steps out; the choices when more than one symbol has the name. */
export async function traceSymbol(link: Link, at: FolderTarget, asked: { name: string; mode: string }): Promise<Traced> {
  const mode = asked.mode === 'calls' ? {} : { mode: asked.mode };
  const answer = await query(link, at, 'trace_path', { function_name: asked.name, direction: 'both', depth: 3, limit: 200, risk_labels: true, ...mode });
  const unclear = ambiguity(answer);
  if (unclear) return { kind: 'choices', choices: unclear.suggestions };
  const sides = traceSides(answer);
  const root = sides.root || asked.name;
  return { kind: 'sides', root, rootName: shortName(root), sides };
}

export type SymbolRead = { kind: 'choices'; message: string; choices: KnowledgeSymbol[] } | { kind: 'snippet'; snippet: Snippet };

export async function readSymbol(link: Link, at: FolderTarget, qn: string): Promise<SymbolRead> {
  const answer = await query(link, at, 'get_code_snippet', { qualified_name: qn, include_neighbors: true, source_mode: 'auto' });
  const unclear = ambiguity(answer);
  if (unclear) return { kind: 'choices', message: unclear.message, choices: unclear.suggestions };
  return { kind: 'snippet', snippet: snippetModel(answer) };
}

export type Analysed = { kind: 'tests'; tests: TestImpact } | { kind: 'impact'; impact: Impact };

export async function analyse(link: Link, at: FolderTarget, asked: Pick<ImpactAsked, 'against' | 'ref'> & { tests: boolean }): Promise<Analysed> {
  const args = impactArgs({ against: asked.against, ref: asked.ref ?? '', scope: asked.tests ? 'tests' : 'impact' });
  const answer = await query(link, at, 'detect_changes', args);
  return asked.tests ? { kind: 'tests', tests: testImpactModel(answer) } : { kind: 'impact', impact: impactModel(answer) };
}

export async function runCypher(link: Link, at: FolderTarget, asked: { query: string; graph: 'code' | 'missed' }): Promise<QueryTable> {
  return queryTable(await query(link, at, 'query_graph', { query: asked.query.trim(), graph: asked.graph, max_rows: 200 }));
}

/** The folder's most called functions: the terminal's list in place of the code map. */
export async function readHubs(link: Link, at: FolderTarget): Promise<Hub[]> {
  return hubs((await runCypher(link, at, { query: HUBS_QUERY, graph: 'code' })).rows);
}

export async function readArchitecture(link: Link, at: FolderTarget): Promise<Architecture> {
  return architectureModel(await query(link, at, 'get_architecture', { aspects: ['overview'] }));
}

export async function readGaps(link: Link, at: FolderTarget): Promise<IndexGaps> {
  return indexGaps(await query(link, at, 'index_status', { verbose: true, diagnostics: 'full' }));
}

/** The repositories inside the folder; null on an engine that does not list them. */
export async function readModules(link: Link, at: FolderTarget): Promise<Modules | null> {
  if (!link.has('knowledge-modules')) return null;
  return modulesModel(await act(link, 'knowledge-modules', at.projectId, at.folder));
}

export async function compareFolders(link: Link, projectId: string, folders: { base: string; target: string }): Promise<Comparison> {
  return compareModel(await act(link, 'knowledge-compare', projectId, folders.base, folders.target, { limit: 1000 }));
}

/** The folder's decision record; empty when it has none. */
export async function readAdr(link: Link, at: FolderTarget): Promise<string> {
  const answer = await act(link, 'knowledge-adr', at.projectId, at.folder, { mode: 'get' });
  return typeof answer.content === 'string' ? answer.content : '';
}
