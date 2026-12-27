// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg.ts — the widget of the project's Mercurial repositories: each with its branch and what is not committed, and its latest
// changesets under it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { partsSummary, partTime } from '../repo-parts';
import type { RepoPart } from '../sources';
import type { HgSource, HgState } from '../sources-git';
import type { Row, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { changesSign, noneOr } from './git-words';

/** With several repositories each has a few changesets, so that all of them are in sight. */
const FEW = 3;

function repoRows({ key, name, repoPath, ...part }: RepoPart<HgState>, { branch, changesets, ...state }: HgState, { most, now }: { most: number; now: number }): Row[] {
  const time = partTime({ key, name, repoPath, ...part }, now);
  const head: Row = {
    key,
    icon: 'folder',
    ...changesSign(state),
    text: `${name} · ${branch}`,
    ...(time && { detail: time }),
    open: state.changed > 0 ? { op: 'open-changes', vcs: 'hg', repoPath } : { op: 'open-tab', tab: 'hg', view: 'history', repoPath },
  };
  const latest = changesets.slice(0, most).map(({ hash, subject, author, at }): Row => ({
    key: `${key}:${hash}`,
    icon: 'commit',
    text: subject || hash.slice(0, 12),
    detail: author,
    meta: agoText(at, now),
    indent: 1,
    open: { op: 'open-commit', vcs: 'hg', repoPath, hash },
  }));
  return [head, ...latest];
}

function hgView({ parts }: HgSource, now: number): WidgetView {
  const { trouble, isLeast, count, asOf } = partsSummary(parts, 'hg', parts.length === 1 ? 'repository' : 'repositories');
  const read = parts.flatMap((part) => part.items.map((state) => ({ part, state })));
  if (!read.length) return noneOr('No Mercurial repositories', trouble);
  const most = read.length > 1 ? FEW : Infinity;
  const rows = read.flatMap(({ part, state }) => repoRows(part, state, { most, now }));
  // A repository has more changesets than were read, or than are listed.
  const isCut = !!isLeast || read.some(({ state }) => state.hasMore || state.changesets.length > most);
  return {
    state: 'ready',
    body: { kind: 'rows', rows },
    count,
    total: rows.length,
    ...(isCut && { isLeast: true }),
    ...(asOf !== undefined && { asOf }),
    ...(trouble && { trouble }),
  };
}

const hg: WidgetDef = {
  ...CATALOG.hg,
  sources: ['hg'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'hg', view: 'history' },
  view: (input) => fromSources(input, ['hg'], ({ hg: source }) => hgView(source, input.now)),
};

export { hg };
