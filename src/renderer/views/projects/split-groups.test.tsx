// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions split in one page, as the sidebar groups them: which sessions are a group and who names it, the
// section and the place the group takes, where a long list may be cut, and the session a click on its heading opens.
import { describe, expect, test } from 'vitest';
import type { TileNode } from '../tiles/tile-layout-model';
import { keepSplitsWhole, listShows, shownItems, splitTarget, splitsOf } from './split-groups';
import type { SplitGroup } from './split-groups';
import type { PSession } from './types';
import { unchecked } from '../../../../testing/stand-in';

const leaf = (session: string): TileNode => ({ session });
const row = (a: TileNode, b: TileNode): TileNode => ({ split: 'row', ratio: 0.5, a, b });
const col = (a: TileNode, b: TileNode): TileNode => ({ split: 'col', ratio: 0.5, a, b });

/** A session whose last event was at `time`. */
const at = (sessionId: string, time = 0, extra: Partial<PSession> = {}): PSession => ({ sessionId, time, ...extra });
const timeOf = (session: PSession): number => unchecked<number>(session.time);
const ids = (sessions: readonly PSession[]): string[] => sessions.map((s) => s.sessionId);
const split = (id: string, head: PSession, ...others: PSession[]): SplitGroup => ({ id, head, sessions: [head, ...others] });

interface Section {
  key: string;
  sessions: PSession[];
  ordered?: boolean;
  splits?: SplitGroup[];
}
/** What the sections show once the groups are whole: each one's key, its sessions, the groups it holds. */
const kept = (sections: Section[], ...splits: SplitGroup[]): [string, string[], string[]][] => keepSplitsWhole(sections, splits, timeOf).map((s) => [s.key, ids(s.sessions), (s.splits ?? []).map((g) => g.id)]);

describe('the groups of a list', () => {
  const sessions = [at('a'), at('b'), at('c'), at('d')];

  test('the panes in reading order: the one at the top left is the first, and names the group', () => {
    const groups = splitsOf([{ id: 'L1', tree: row(col(leaf('c'), leaf('a')), leaf('b')) }], sessions);
    expect(groups.map((g) => [g.id, g.head.sessionId, ids(g.sessions)])).toEqual([['L1', 'c', ['c', 'a', 'b']]]);
  });

  test('an archived session, or one the list does not have, is not in it: the next pane names it', () => {
    const listed = [at('a', 0, { archived: 1 }), at('b'), at('c')];
    const groups = splitsOf([{ id: 'L1', tree: row(leaf('a'), row(leaf('gone'), col(leaf('b'), leaf('c')))) }], listed);
    expect(groups.map((g) => [g.head.sessionId, ids(g.sessions)])).toEqual([['b', ['b', 'c']]]);
  });

  test('one session alone is no group', () => {
    expect(splitsOf([{ id: 'L1', tree: row(leaf('a'), leaf('gone')) }], sessions)).toEqual([]);
  });
});

describe('the place of a group', () => {
  test('without a split the sections are the ones given', () => {
    const sections = [{ key: 'now', sessions: [at('a')] }];
    expect(keepSplitsWhole(sections, [], timeOf)).toBe(sections);
  });

  test('a new session beside an old one does not go on top: the group stands where its first session would', () => {
    const [first, fresh] = [at('first', 10), at('fresh', 90)];
    expect(kept([{ key: 'now', sessions: [fresh, at('x', 50), first, at('y', 5)] }], split('L1', first, fresh))).toEqual([['now', ['x', 'first', 'fresh', 'y'], ['L1']]]);
  });

  test('it is never cut in two: all of it goes in the first section that has one of its sessions', () => {
    const [stopped, running] = [at('stopped', 10), at('running', 90)];
    const sections = [
      { key: 'now', sessions: [running, at('x', 50)] },
      { key: 'today', sessions: [at('y', 20), stopped] },
      { key: 'older', sessions: [at('z', 1)] },
    ];
    expect(kept(sections, split('L1', stopped, running))).toEqual([
      ['now', ['x', 'stopped', 'running'], ['L1']],
      ['today', ['y'], []],
      ['older', ['z'], []],
    ]);
  });

  test('in an ordered section it takes the place of its first session there, whoever names it', () => {
    const [head, star] = [at('head', 99), at('star', 1, { starred: 1 })];
    const sections = [
      { key: 'pinned', ordered: true, sessions: [at('p1', 5), star, at('p2', 70)] },
      { key: 'now', sessions: [head] },
    ];
    expect(kept(sections, split('L1', head, star))).toEqual([
      ['pinned', ['p1', 'head', 'star', 'p2'], ['L1']],
      ['now', [], []],
    ]);
  });

  test('two sessions of a group in an ordered section are there once, and one whose group is elsewhere is not', () => {
    const [a, b, c, d] = [at('a', 1), at('b', 2), at('c', 3), at('d', 4)];
    const sections = [
      { key: 'first', ordered: true, sessions: [c, a, b] },
      { key: 'second', ordered: true, sessions: [d, at('x')] },
    ];
    expect(kept(sections, split('L1', b, a), split('L2', c, d))).toEqual([
      ['first', ['c', 'd', 'b', 'a'], ['L1', 'L2']],
      ['second', ['x'], []],
    ]);
  });

  test('two groups of a section keep the order of their first sessions', () => {
    const [a, b, c, d] = [at('a', 10), at('b', 80), at('c', 20), at('d', 5)];
    expect(kept([{ key: 'now', sessions: [b, c, a, d] }], split('L1', a, b), split('L2', c, d))).toEqual([['now', ['c', 'd', 'a', 'b'], ['L1', 'L2']]]);
  });

  test('a group no section has changes nothing', () => {
    expect(kept([{ key: 'now', sessions: [at('x', 1)] }], split('L1', at('a'), at('b')))).toEqual([['now', ['x'], []]]);
  });
});

describe('the rows of a list', () => {
  const [a, b, c, d] = [at('a', 40), at('b', 30), at('c', 20), at('d', 10)];
  /** The rows of a list of `limit`: a session's id, or a group's sessions. */
  const shown = (sessions: PSession[], limit: number, ...splits: SplitGroup[]): (string | string[])[] => shownItems({ sessions, splits }, limit, timeOf).map((item) => ('split' in item ? ids(item.split.sessions) : item.session.sessionId));

  test('a group stands in the place of its sessions, the others are rows of their own', () => {
    expect(shown([a, b, c, d], Infinity, split('L1', b, c))).toEqual(['a', ['b', 'c'], 'd']);
  });

  test('a long list shows its newest sessions, up to the limit', () => {
    expect(shownItems({ sessions: [a, b, c, d] }, 2, timeOf)).toEqual([{ session: a }, { session: b }]);
  });

  test('a group is never cut: with one of its sessions come the others', () => {
    expect([1, 2, 3].map((limit) => shown([a, b, c, d], limit, split('L1', b, c)))).toEqual([['a'], ['a', ['b', 'c']], ['a', ['b', 'c']]]);
  });

  test('a new session beside an old one is not left among the older ones, where its page stands', () => {
    const fresh = at('fresh', 99);
    expect(shown([a, b, c, d, fresh], 2, split('L1', d, fresh))).toEqual(['a', ['d', 'fresh']]);
  });

  test('whether a list shows a session', () => {
    const list = { sessions: [a, b, c, d], splits: [split('L1', b, c)] };
    expect(['a', 'b', 'c', 'd', 'nobody'].map((id) => listShows(list, 2, timeOf, id))).toEqual([true, true, true, false, false]);
  });
});

test('the heading opens the session on screen, else the first that runs, else the one that names it', () => {
  const group = split('L1', at('a'), at('b'), at('c'));
  const opened = (active: string | null, ...running: string[]): string => splitTarget(group, active, (id) => running.includes(id)).sessionId;
  expect(opened('c', 'a', 'b')).toBe('c');
  expect(opened('elsewhere', 'b', 'c')).toBe('b');
  expect(opened(null)).toBe('a');
});
