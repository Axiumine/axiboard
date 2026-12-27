// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts — the widgets of the Node Knowledge tab: how the code graph of each folder is, what it left out, and what the
// graphs say of the code: the functions called most and the languages.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { jobActive, jobText, shortName } from '../../knowledge-model';
import { CATALOG } from '../catalog';
import type { SourceName } from '../sources';
import type { ArchitectureSource, FolderCode, FolderGraph, GraphFolder, GraphsSource } from '../sources-knowledge';
import type { Action, Bar, Row, RowButton, Trouble, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { pastText } from '../when';
import type { WidgetDef } from '../widget';
import { countText, noneOr, numberText } from './git-words';

const NO_GRAPH = 'No code graph yet';

const KNOWLEDGE = { op: 'open-tab', tab: 'knowledge' } as const satisfies Action;

/** The graphs that could not be read, with a button to read them again; none when all were. */
function troubleIn(unread: readonly { name: string; message: string }[], source: SourceName): Trouble | undefined {
  if (!unread.length) return undefined;
  return {
    text: unread.length === 1 ? 'A code graph could not be read' : `${unread.length} code graphs could not be read`,
    why: unread.map(({ name, message }) => `${name}: ${message}`).join('\n'),
    act: { label: 'Retry', action: { op: 'read-again', sources: [source] } },
  };
}

const unreadIn = ({ folders }: GraphsSource): { name: string; message: string }[] => folders.flatMap(({ name, unread }) => (unread === undefined ? [] : { name, message: unread }));

// --- The graph of each folder ---

/** How large it is, and when it was made: “8,214 nodes · 17,930 links · 5m ago”. */
const graphText = ({ nodes, links, indexedAt }: FolderGraph, now: number): string => [countText(nodes, 'node'), countText(links, 'link'), pastText(indexedAt, now)].filter(Boolean).join(' · ');

/** Index, or Refresh for a graph that is there; nothing while it is being indexed, so that it is not asked for twice. */
function indexButton({ path, graph, job, unread }: GraphFolder): RowButton[] {
  if (jobActive(job)) return [];
  return [{ label: graph || unread !== undefined ? 'Refresh' : 'Index', action: { op: 'index-folder', folder: path } }];
}

function folderSign({ graph, job, unread }: GraphFolder): Pick<Row, 'state' | 'tone'> {
  if (jobActive(job)) return { state: jobText(job && { state: job.state, ...(job.kind && { kind: job.kind }) }), tone: 'busy' };
  if (job?.state === 'failed') return { state: 'Indexing failed', tone: 'bad' };
  if (unread !== undefined) return { state: 'Not read', tone: 'bad' };
  return graph ? {} : { state: 'Not indexed' };
}

function folderRow(folder: GraphFolder, now: number): Row {
  const { path, name, graph, job, unread } = folder;
  const why = [job?.state === 'failed' ? job.error : '', unread].filter(Boolean).join(' · ');
  const detail = why || (graph ? graphText(graph, now) : '');
  return { key: path, icon: 'graph', ...folderSign(folder), text: name, ...(detail && { detail, lines: 1 }), buttons: indexButton(folder), open: { ...KNOWLEDGE, view: 'overview', repoPath: path } };
}

function graphsView(source: GraphsSource, now: number): WidgetView {
  const { folders } = source;
  if (!folders.length) return { state: 'empty', text: 'No folders' };
  const trouble = troubleIn(unreadIn(source), 'graphs');
  return { state: 'ready', body: { kind: 'rows', rows: folders.map((folder) => folderRow(folder, now)) }, total: folders.length, ...(trouble && { trouble }) };
}

const kgraph: WidgetDef = {
  ...CATALOG.kgraph,
  sources: ['graphs'],
  shape: 'rows',
  view: (input) => fromSources(input, ['graphs'], ({ graphs }) => graphsView(graphs, input.now)),
};

// --- What is not in the graphs ---

type Gaps = Pick<FolderGraph, 'leftOut' | 'inPart' | 'unreadable'>;

/** The files of a folder that are not in its graph, or not all of them. */
const gapsIn = ({ leftOut, inPart, unreadable }: Gaps): number => leftOut + inPart + unreadable;

/** The same in the words of the tab. */
const gapsText = ({ leftOut, inPart, unreadable }: Gaps): string => [leftOut ? `${numberText(leftOut)} left out` : '', inPart ? `${numberText(inPart)} read in part` : '', unreadable ? `${numberText(unreadable)} could not be read` : ''].filter(Boolean).join(' · ');

function coverageView(source: GraphsSource): WidgetView {
  const trouble = troubleIn(unreadIn(source), 'graphs');
  const read = source.folders.flatMap(({ path, name, graph }) => (graph ? { path, name, graph } : []));
  if (!read.length) return noneOr(NO_GRAPH, trouble);
  const rows = read.flatMap(({ path, name, graph }): Row[] => {
    const files = gapsIn(graph);
    if (!files) return [];
    return [{ key: path, icon: 'folder', ...(graph.unreadable > 0 && { tone: 'warn' }), text: name, detail: gapsText(graph), lines: 1, meta: countText(files, 'file'), open: { ...KNOWLEDGE, view: 'coverage', repoPath: path } }];
  });
  if (!rows.length) return noneOr('Everything was read', trouble);
  const files = read.reduce((sum, { graph }) => sum + gapsIn(graph), 0);
  return { state: 'ready', body: { kind: 'rows', rows }, count: countText(files, 'file'), total: rows.length, ...(trouble && { trouble }) };
}

const coverage: WidgetDef = {
  ...CATALOG.coverage,
  sources: ['graphs'],
  shape: 'rows',
  view: (input) => fromSources(input, ['graphs'], ({ graphs }) => coverageView(graphs)),
};

// --- What the graphs say of the code ---

const MOST_CALLED = 10;

/** The most called of all the folders; with several of them, each says which one it is of. */
function calledRows(folders: readonly FolderCode[]): Row[] {
  const all = folders.flatMap(({ path, name: folder, called }) => called.map((symbol) => ({ ...symbol, path, folder })));
  all.sort((a, b) => b.callers - a.callers);
  return all.slice(0, MOST_CALLED).map(({ name, callers, path, folder }) => ({
    key: `${path}:${name}`,
    icon: 'graph',
    text: shortName(name),
    ...(folders.length > 1 && { detail: folder, lines: 1 }),
    meta: countText(callers, 'caller'),
    open: { op: 'open-symbol', folder: path, name },
  }));
}

function hotspotsView({ folders, unread }: ArchitectureSource): WidgetView {
  const trouble = troubleIn(unread, 'architecture');
  if (!folders.length) return noneOr(NO_GRAPH, trouble);
  const rows = calledRows(folders);
  if (!rows.length) return noneOr('No function is called by another', trouble);
  return { state: 'ready', body: { kind: 'rows', rows }, total: rows.length, ...(trouble && { trouble }) };
}

const hotspots: WidgetDef = {
  ...CATALOG.hotspots,
  sources: ['architecture'],
  shape: 'rows',
  view: (input) => fromSources(input, ['architecture'], ({ architecture }) => hotspotsView(architecture)),
};

function langsView({ folders, unread }: ArchitectureSource): WidgetView {
  const trouble = troubleIn(unread, 'architecture');
  if (!folders.length) return noneOr(NO_GRAPH, trouble);
  const files = new Map<string, number>();
  for (const { language, files: count } of folders.flatMap(({ languages }) => languages)) files.set(language, (files.get(language) ?? 0) + count);
  const sorted = [...files].filter(([, count]) => count > 0).sort(([a, one], [b, other]) => other - one || a.localeCompare(b));
  const most = sorted.at(0)?.[1];
  if (!most) return noneOr('No files in the code graph', trouble);
  const bars = sorted.map(([language, count]): Bar => ({ key: language, label: language, share: count / most, text: numberText(count), title: `${language}: ${countText(count, 'file')}`, open: { ...KNOWLEDGE, view: 'overview' } }));
  const total = sorted.reduce((sum, [, count]) => sum + count, 0);
  return { state: 'ready', body: { kind: 'bars', bars, as: 'list' }, count: countText(total, 'file'), ...(trouble && { trouble }) };
}

const langs: WidgetDef = {
  ...CATALOG.langs,
  sources: ['architecture'],
  shape: 'bars',
  view: (input) => fromSources(input, ['architecture'], ({ architecture }) => langsView(architecture)),
};

export { coverage, hotspots, kgraph, langs };
