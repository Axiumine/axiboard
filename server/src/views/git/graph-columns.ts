// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The columns of the History (Date, Author, Commit), as many as the width leaves room for beside the subject, and what a
// row says of its branches, tags and dates.
import { formatGraphDate } from '@axiboard/shared/git-graph-date';
import { pairedRemote } from '@axiboard/shared/git-graph-rows';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import type { GraphSettings } from './graph-settings';

/** The widths of the columns shown; 0 for one that is not. */
export interface Columns {
  readonly date: number;
  readonly author: number;
  readonly commit: number;
}

const DATE_WIDTHS: Readonly<Record<string, number>> = { 'date-only': 12, iso: 17, 'iso-date-only': 11, relative: 15 };
const DATE_TIME = 18;
const AUTHOR = 15;
const PICTURE = 3;
const COMMIT = 9;
/** What the subject keeps at least, and what stands before it: the cursor, the tick, a few lanes. */
const SUBJECT = 24;
const BEFORE = 9;

/** The longest hash of the commits, as Git or Mercurial shortens it: the column holds it whole. */
export const hashLength = (rows: readonly Pick<RepoRow, 'kind' | 'shortHash'>[]): number => rows.reduce((most, row) => (row.kind === 'uncommitted' ? most : Math.max(most, row.shortHash.length)), 0);

/** `hash`: the length of the longest one shown. */
export function columnsFor(width: number, settings: GraphSettings, pictures: boolean, hash = 0): Columns {
  const dated = DATE_WIDTHS[settings.dateFormat] ?? DATE_TIME;
  const picture = pictures ? PICTURE : 0;
  const wanted = {
    date: settings.date ? dated : 0,
    author: settings.author ? AUTHOR + picture : 0,
    // One column of room before it.
    commit: settings.commit ? Math.max(COMMIT, hash + 1) : 0,
  };
  let room = width - BEFORE - SUBJECT - wanted.date - wanted.author - wanted.commit;
  // A narrow screen loses the hash first, then the author, then the date.
  for (const column of ['commit', 'author', 'date'] as const) {
    if (room >= 0) break;
    room += wanted[column];
    wanted[column] = 0;
  }
  return wanted;
}

export const dateText = (row: Pick<RepoRow, 'authorDate' | 'commitDate'>, settings: GraphSettings): string => formatGraphDate(settings.byCommitDate ? row.commitDate : row.authorDate, settings.dateFormat);

type Labelled = Pick<RepoRow, 'refs' | 'kind' | 'stashRef' | 'stashIndex'>;

/** What a stash is asked by: stash@{0}, or a Mercurial shelve's name. */
export const stashName = (row: Pick<RepoRow, 'stashRef' | 'stashIndex'>): string => row.stashRef ?? `stash@{${String(row.stashIndex)}}`;

/** "[main|origin] [origin/dev] <v1>", and "(stash@{0})" on a stash. */
export function refsText(row: Labelled, combine: boolean): string {
  const refs = row.refs ?? { heads: [], remotes: [], tags: [] };
  const used = new Set<string>();
  const heads = refs.heads.map((name) => {
    const pair = combine ? pairedRemote(refs.remotes, name, used) : undefined;
    if (!pair) return `[${name}]`;
    used.add(`${pair.remote}/${pair.name}`);
    return `[${name}|${pair.remote}]`;
  });
  const remotes = refs.remotes.filter((one) => !used.has(`${one.remote}/${one.name}`)).map(({ remote, name }) => `[${remote}/${name}]`);
  const tags = refs.tags.map((name) => `<${name}>`);
  const stash = row.kind === 'stash' ? [`(${stashName(row)})`] : [];
  return [...heads, ...remotes, ...tags, ...stash].join(' ');
}
