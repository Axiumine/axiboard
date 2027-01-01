// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views read of a folder's code graph: the read-only tools of codebase-memory-mcp, asked through
// the engine as a phone asks them.
import { HUBS_QUERY, hubs } from '@axiboard/shared/knowledge-hubs';
import type { Hub } from '@axiboard/shared/knowledge-hubs';
import { codePage, codeSearchArgs, coverageArgs, impactAfter, isOneStep, relInFolder, symbolPage, symbolSearchArgs, traceArgs, traceRoot } from '@axiboard/shared/knowledge-ask';
import type { CodePage, SearchFilters, SymbolPage } from '@axiboard/shared/knowledge-ask';
import { ambiguity, architectureModel, compareModel, coverageModel, indexGaps, modulesModel, outlineModel, queryTable, schemaModel, snippetModel, testImpactModel, traceSides } from '@axiboard/shared/knowledge-model';
import type { Architecture, Comparison, Coverage, Impact, IndexGaps, KnowledgeSymbol, Modules, Outline, QueryTable, Schema, Snippet, TestImpact, TraceSides, TraceTree } from '@axiboard/shared/knowledge-model';
import { impactArgs } from '@axiboard/shared/knowledge-view';
import type { Params } from '@axiboard/shared/remote/contract';
import type { KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { messageOf } from '../../ui/hooks';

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

export type SearchKind = 'symbols' | 'code';
export type Asked = SearchFilters & { readonly kind: SearchKind };
/** A page of results, with what was asked of it: More and the ignored files ask the same, whatever was written since. */
export type SearchPage = (SymbolPage | CodePage) & { readonly asked: Asked };

async function pageOf(link: Link, at: FolderTarget, asked: Asked, prev: SearchPage | null): Promise<SymbolPage | CodePage> {
  if (asked.kind === 'code') {
    const before = prev?.kind === 'code' ? prev : null;
    return codePage(before, await query(link, at, 'search_code', codeSearchArgs(asked, before)));
  }
  const before = prev?.kind === 'symbols' ? prev : null;
  return symbolPage(before, await query(link, at, 'search_graph', symbolSearchArgs(asked, before)));
}

/** One page of a search: the first, or the one after `prev`, added to it. */
export async function search(link: Link, at: FolderTarget, asked: Asked, prev: SearchPage | null): Promise<SearchPage> {
  return { ...(await pageOf(link, at, asked, prev)), asked };
}

export interface TraceAsked {
  readonly name: string;
  /** What the function is called where `name` is its qualified name. */
  readonly label: string;
  readonly mode: string;
  readonly direction: string;
  readonly depth: number;
  readonly tests: boolean;
  readonly show: 'graph' | 'list';
}

export type Traced = { kind: 'choices'; message: string; choices: KnowledgeSymbol[] } | { kind: 'found'; sides: TraceSides; tree: TraceTree | null; raw: string | null };

/** Who calls a function and what it calls: one step for the graph, `depth` for the lists; or which symbol is meant. */
export async function traceSymbol(link: Link, at: FolderTarget, asked: TraceAsked): Promise<Traced> {
  const graph = asked.show === 'graph';
  const depth = graph ? 1 : Math.max(1, Math.min(10, asked.depth));
  const answer = await query(link, at, 'trace_path', traceArgs(asked.name, { ...asked, depth }));
  const unclear = ambiguity(answer);
  if (unclear) return { kind: 'choices', message: unclear.message, choices: unclear.suggestions };
  const sides = traceSides(answer);
  const raw = sides.callers.length || sides.callees.length ? null : JSON.stringify(answer, null, 2);
  return { kind: 'found', sides, tree: graph ? traceRoot(sides, asked.label, asked.name) : null, raw };
}

/** The next step of a node of the graph, on its side; none when its name is not one symbol's. */
export async function traceStep(link: Link, at: FolderTarget, asked: Pick<TraceAsked, 'mode' | 'tests'>, node: { qn: string; side: string }): Promise<KnowledgeSymbol[] | null> {
  const direction = node.side === 'callers' ? 'inbound' : 'outbound';
  const answer = await query(link, at, 'trace_path', traceArgs(node.qn, { ...asked, depth: 1, direction }));
  if (ambiguity(answer)) return null;
  const sides = traceSides(answer);
  return (node.side === 'callers' ? sides.callers : sides.callees).filter(isOneStep);
}

export type SymbolRead = { kind: 'choices'; message: string; choices: KnowledgeSymbol[] } | { kind: 'snippet'; snippet: Snippet; outline: Outline | null };

/** The other symbols of a symbol's file; none when they cannot be read, as the symbol itself shows without them. */
async function readOutline(link: Link, at: FolderTarget, file: string | null): Promise<Outline | null> {
  const rel = relInFolder(at.folder, file ?? '');
  if (!rel) return null;
  return query(link, at, 'get_file_outline', { file_path: rel, limit: 200 }).then(outlineModel, () => null);
}

export async function readSymbol(link: Link, at: FolderTarget, qn: string): Promise<SymbolRead> {
  const answer = await query(link, at, 'get_code_snippet', { qualified_name: qn, include_neighbors: true, source_mode: 'auto' });
  const unclear = ambiguity(answer);
  if (unclear) return { kind: 'choices', message: unclear.message, choices: unclear.suggestions };
  const snippet = snippetModel(answer);
  return { kind: 'snippet', snippet, outline: await readOutline(link, at, snippet.file) };
}

export interface ImpactForm {
  readonly against: string;
  readonly ref: string;
  readonly scope: string;
  readonly depth: number;
  readonly fixpoint: boolean;
}

/** An impact keeps the form it was asked with: More asks for its next page with the same. */
export type Analysed = { kind: 'tests'; tests: TestImpact } | { kind: 'impact'; impact: Impact; asked: ImpactForm };

/** What a change reaches, or the tests to run; after `prev`, its next page of dependents. */
export async function analyse(link: Link, at: FolderTarget, form: ImpactForm, prev: Impact | null): Promise<Analysed> {
  const answer = await query(link, at, 'detect_changes', impactArgs({ ...form, cursor: prev?.impactedCursor }));
  if (form.scope === 'tests') return { kind: 'tests', tests: testImpactModel(answer) };
  return { kind: 'impact', impact: impactAfter(prev, answer), asked: form };
}

export async function runCypher(link: Link, at: FolderTarget, asked: { query: string; graph: 'code' | 'missed'; offset?: number }): Promise<QueryTable> {
  return queryTable(await query(link, at, 'query_graph', { query: asked.query.trim(), graph: asked.graph, max_rows: 200, offset: asked.offset ?? 0 }));
}

/** The folder's most called functions: the terminal's list in place of the code map. */
export async function readHubs(link: Link, at: FolderTarget): Promise<Hub[]> {
  return hubs((await runCypher(link, at, { query: HUBS_QUERY, graph: 'code' })).rows);
}

export interface Overview {
  readonly arch: Architecture;
  readonly schema: Schema;
}

export async function readOverview(link: Link, at: FolderTarget): Promise<Overview> {
  const [arch, schema] = await Promise.all([query(link, at, 'get_architecture', { aspects: ['overview'] }), readSchema(link, at)]);
  return { arch: architectureModel(arch), schema };
}

export async function readSchema(link: Link, at: FolderTarget): Promise<Schema> {
  return schemaModel(await query(link, at, 'get_graph_schema', { limit: 100 }));
}

export async function readCycles(link: Link, at: FolderTarget): Promise<Architecture> {
  return architectureModel(await query(link, at, 'get_architecture', { aspects: ['cycles'] }));
}

export async function readGaps(link: Link, at: FolderTarget): Promise<IndexGaps> {
  return indexGaps(await query(link, at, 'index_status', { verbose: true, diagnostics: 'full' }));
}

/** What the index says of the files and folders typed; null when nothing was. */
export async function checkPaths(link: Link, at: FolderTarget, typed: string): Promise<Coverage | null> {
  const args = coverageArgs(typed);
  return args ? coverageModel(await query(link, at, 'check_index_coverage', args)) : null;
}

/** The repositories inside the folder, or why they cannot be listed; null on an engine that does not list them. */
export type Inside = { modules: Modules } | { error: string } | null;

export async function readModules(link: Link, at: FolderTarget): Promise<Inside> {
  if (!link.has('knowledge-modules')) return null;
  return act(link, 'knowledge-modules', at.projectId, at.folder).then(
    (answer): Inside => ({ modules: modulesModel(answer) }),
    (error: unknown): Inside => ({ error: messageOf(error) }),
  );
}

export async function compareFolders(link: Link, projectId: string, folders: { base: string; target: string }): Promise<Comparison> {
  return compareModel(await act(link, 'knowledge-compare', projectId, folders.base, folders.target, { limit: 1000 }));
}

/** The folder's decision record; empty when it has none. */
export async function readAdr(link: Link, at: FolderTarget): Promise<string> {
  const answer = await act(link, 'knowledge-adr', at.projectId, at.folder, { mode: 'get' });
  return typeof answer.content === 'string' ? answer.content : '';
}
