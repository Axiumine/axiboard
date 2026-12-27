// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts — the widgets of what is in the project's Git repositories: the repositories, what is not committed, the latest
// commits and how many a day had. Those of the worktrees are in worktrees.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { itemsOf, partsSummary, partTime, totalOf } from '../repo-parts';
import type { RepoPart } from '../sources';
import type { ChangedFile, DaysSource, GitSource, GitState, GraphSource } from '../sources-git';
import type { Cell, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { dayText } from '../when';
import type { WidgetDef } from '../widget';
import { agoLong, branchText, changesSign, countText, isOfSeveral, linesText, noneOr, upstreamText } from './git-words';

/** A folder of the project with its state; one that was never read has none. */
interface Folder {
  part: RepoPart<GitState>;
  state: GitState;
}

const foldersOf = (parts: GitSource['parts']): Folder[] => parts.flatMap((part) => part.items.map((state) => ({ part, state })));

/** Where it stands against the others is always in sight, as what is not committed: a narrow card has no room for a `meta`. */
function repoRow({ part, state }: Folder, now: number): Row {
  const { branch, head, upstream, fetchedAt, changed } = state;
  const sign = changesSign(state);
  const isEven = upstream?.ahead === 0 && upstream.behind === 0;
  const fetched = upstream && fetchedAt !== null ? `fetched ${agoLong(fetchedAt, now)}` : '';
  const detail = [partTime(part, now), fetched].filter(Boolean).join(' · ');
  return {
    key: part.key,
    icon: 'folder',
    tone: changed > 0 || isEven ? sign.tone : 'neutral',
    text: `${part.name} · ${branchText(branch, head)}`,
    ...(detail && { detail }),
    state: `${sign.state} · ${head === null ? 'no commits yet' : upstreamText(upstream)}`,
    open: { op: 'open-tab', tab: 'git', view: 'history', repoPath: part.repoPath },
  };
}

function reposView({ parts }: GitSource, now: number): WidgetView {
  const { trouble, total, isLeast, asOf } = partsSummary(parts, 'git', '');
  const folders = foldersOf(parts);
  if (!folders.length) return noneOr('No repositories', trouble);
  return {
    state: 'ready',
    body: { kind: 'rows', rows: folders.map((folder) => repoRow(folder, now)) },
    count: countText(folders.length, 'folder', isLeast),
    total,
    ...(isLeast && { isLeast }),
    ...(asOf !== undefined && { asOf }),
    ...(trouble && { trouble }),
  };
}

const repos: WidgetDef = {
  ...CATALOG.repos,
  sources: ['git'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'history' },
  view: (input) => fromSources(input, ['git'], ({ git }) => reposView(git, input.now)),
};

/** What the numbers of its lines do not say. */
const KINDS: Record<ChangedFile['kind'], { word: string; tone: Tone }> = {
  conflicted: { word: 'conflict', tone: 'bad' },
  deleted: { word: 'deleted', tone: 'neutral' },
  renamed: { word: 'renamed', tone: 'neutral' },
  untracked: { word: 'new', tone: 'neutral' },
  added: { word: 'new', tone: 'neutral' },
  modified: { word: '', tone: 'neutral' },
};

function fileRow({ part }: Folder, file: ChangedFile, isIndented: boolean): Row {
  const { path, oldPath, code, kind, side } = file;
  const { word, tone } = KINDS[kind];
  // A folder of new files ends with one.
  const slash = path.lastIndexOf('/', path.length - 2);
  const lines = linesText(file);
  const isConflict = kind === 'conflicted';
  const detail = [isConflict ? '' : word, path.slice(0, Math.max(0, slash)), oldPath ? `was ${oldPath}` : ''].filter(Boolean).join(' · ');
  // Without numbers, the word is what there is to say of it where there is no room for the detail.
  const meta = lines || (isConflict ? '' : word);
  return {
    key: `${part.key}:${path}`,
    icon: 'file',
    tone,
    text: path.slice(slash + 1),
    ...(detail && { detail }),
    ...(isConflict && { state: word }),
    ...(meta && { meta }),
    ...(isIndented && { indent: 1 }),
    open: { op: 'open-changes', vcs: 'git', repoPath: part.repoPath, file: { path, oldPath, code, kind, side } },
  };
}

function changesRows(folder: Folder, isOneOfSeveral: boolean, now: number): Row[] {
  const { part, state } = folder;
  const files = state.files.map((file) => fileRow(folder, file, isOneOfSeveral));
  if (!isOneOfSeveral) return files;
  const time = partTime(part, now);
  return [
    {
      key: part.key,
      isHeading: true,
      icon: 'folder',
      text: `${part.name} · ${branchText(state.branch, state.head)}`,
      ...(time && { detail: time }),
      meta: [countText(state.changed, 'file', state.isLeast), linesText(state)].filter(Boolean).join(' · '),
      open: { op: 'open-changes', vcs: 'git', repoPath: part.repoPath },
    },
    ...files,
  ];
}

/** The lines of all the folders; none when those of one were not counted, as the sum would be short. */
function allLines(states: readonly GitState[]): string {
  const sum = (key: 'added' | 'removed'): number | null => states.reduce<number | null>((all, state) => (all === null || state[key] === null ? null : all + state[key]), 0);
  return linesText({ added: sum('added'), removed: sum('removed') });
}

function changesView({ parts }: GitSource, now: number): WidgetView {
  const { trouble, isLeast: isPart, asOf } = partsSummary(parts, 'git', '');
  const changed = foldersOf(parts).filter(({ state }) => state.changed > 0);
  if (!changed.length) return noneOr('Nothing to commit', trouble);
  const total = changed.reduce((sum, { state }) => sum + state.changed, 0);
  const isLeast = !!isPart || changed.some(({ state }) => state.isLeast);
  const lines = isPart ? '' : allLines(changed.map(({ state }) => state));
  const isOneOfSeveral = isOfSeveral(parts);
  return {
    state: 'ready',
    body: { kind: 'rows', rows: changed.flatMap((folder) => changesRows(folder, isOneOfSeveral, now)) },
    count: [countText(total, 'file', isLeast), lines].filter(Boolean).join(' · '),
    total,
    ...(isLeast && { isLeast }),
    ...(asOf !== undefined && { asOf }),
    ...(trouble && { trouble }),
  };
}

const changes: WidgetDef = {
  ...CATALOG.changes,
  sources: ['git'],
  shape: 'rows',
  opens: { op: 'open-changes', vcs: 'git' },
  view: (input) => fromSources(input, ['git'], ({ git }) => changesView(git, input.now)),
};

/** The repositories with commits, which the graph draws one at a time. */
const graphsOf = ({ parts }: GraphSource): GraphSource['parts'] => parts.filter(({ items }) => items.length > 0);

function graphView(source: GraphSource): WidgetView {
  const { asOf, trouble } = partsSummary(source.parts, 'graph', '');
  const graphs = graphsOf(source);
  if (!graphs.length) return noneOr('No commits yet', trouble);
  // With several, the one that is drawn is the one shown in the list to choose from.
  const count = graphs.length === 1 ? graphs.map(({ name }) => name).join('') : countText(graphs.length, 'folder');
  return { state: 'ready', body: { kind: 'own' }, count, ...(asOf !== undefined && { asOf }), ...(trouble && { trouble }) };
}

const graph: WidgetDef = {
  ...CATALOG.graph,
  sources: ['graph'],
  shape: 'own',
  opens: { op: 'open-tab', tab: 'git', view: 'history' },
  view: (input) => fromSources(input, ['graph'], ({ graph: source }) => graphView(source)),
};

const WEEKS = 26;

/** The day after one named “2026-12-23”: at noon, no change of the clock moves it to another. */
function dayAfter(day: string, days: number): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const at = new Date(Date.UTC(year, month - 1, date + days, 12));
  return at.toISOString().slice(0, 10);
}

/** From which share of the days with commits on a day has each level, when that many have fewer. */
const LEVELS = [
  [0.75, 4],
  [0.5, 3],
  [0.25, 2],
] as const;

/** Four levels, a quarter of the days with commits in each: one day of a hundred does not make all the others look the same. */
function levelsOf(counts: readonly number[]): (count: number) => Cell['level'] {
  const active = counts.filter((count) => count > 0);
  return (count) => {
    if (count <= 0) return 0;
    const fewer = active.filter((other) => other < count).length;
    return LEVELS.find(([share]) => fewer > Math.floor(share * active.length))?.[1] ?? 1;
  };
}

function heatView({ today, from, parts }: DaysSource): WidgetView {
  const { trouble } = partsSummary(parts, 'days', '');
  const total = totalOf(parts);
  const known = total.isWhole ? total.count : total.atLeast;
  if (!known) return noneOr(`No commits in ${WEEKS} weeks`, trouble);
  const byDay = new Map<string, number>();
  for (const { day, count } of itemsOf(parts)) byDay.set(day, (byDay.get(day) ?? 0) + count);
  const levelOf = levelsOf([...byDay.values()]);
  const cells: Cell[] = [];
  for (let day = from; day <= today; day = dayAfter(day, 1)) {
    const count = byDay.get(day) ?? 0;
    cells.push({ key: day, level: levelOf(count), title: `${dayText(day)}: ${count ? countText(count, 'commit') : 'no commits'}` });
  }
  return {
    state: 'ready',
    body: { kind: 'strip', cells, rowsPerColumn: 7, caption: `${countText(known, 'commit', !total.isWhole)} in ${WEEKS} weeks` },
    ...(trouble && { trouble }),
  };
}

const heat: WidgetDef = {
  ...CATALOG.heat,
  sources: ['days'],
  shape: 'strip',
  opens: { op: 'open-tab', tab: 'git', view: 'history' },
  view: (input) => fromSources(input, ['days'], ({ days }) => heatView(days)),
};

export { changes, graph, graphsOf, heat, repos };
