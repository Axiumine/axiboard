// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { dividersOf, GAP, paneRects } from '../geometry';
import { addable, goneSessions, sessionsIn } from '../sessions';
import { dropPanes, layoutOf, MOST_PANES, neighborPane, rekeyPanes, removePane, resizeSplit, splitPane, splitScope, useSplitState, zoom } from '../store';
import { sideOfKey } from '../arrows';
import { tileIds } from '@axiboard/shared/tile-layout';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({ loadPrefs: () => mockPrefs, savePrefs: (patch: object) => Object.assign(mockPrefs, patch) }));
let mockComputer: { deviceId: string } | null = { deviceId: 'studio' };
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => ({ desktop: mockComputer }) } }));

const scope = 'computer:studio';
const panes = (id: string, where = scope) => tileIds(layoutOf(where, id)?.tree);

beforeEach(() => {
  delete mockPrefs.splitLayouts;
  zoom(null);
});

describe('the splits of this device', () => {
  it('splits right and down, keeps what it made and finds it by any of its sessions', () => {
    expect(splitPane(scope, 'a', 'b', 'right')).toBe(true);
    expect(splitPane(scope, 'b', 'c', 'down')).toBe(true);
    expect(panes('c')).toEqual(['a', 'b', 'c']);
    expect(mockPrefs.splitLayouts).toContain('"session":"c"');
    expect(neighborPane(scope, 'a', 'right')).toBe('b');
    expect(neighborPane(scope, 'b', 'down')).toBe('c');
    expect(neighborPane(scope, 'a', 'left')).toBeNull();
  });

  it('keeps a split for each computer and each session window', () => {
    expect(splitScope()).toBe(scope);
    expect(splitScope('a')).toBe('computer:studio:window:a');
    mockComputer = null;
    expect(splitScope()).toBe('computer:demo');
    mockComputer = { deviceId: 'studio' };
    splitPane(scope, 'a', 'b');
    expect(layoutOf('computer:other', 'a')).toBeNull();
  });

  it('holds six panes, and moves one that is in it already', () => {
    let last = 's0';
    for (let n = 1; n < MOST_PANES; n++) expect(splitPane(scope, last, (last = `s${n}`))).toBe(true);
    expect(splitPane(scope, last, 'more')).toBe(false);
    expect(splitPane(scope, 's0', last, 'right')).toBe(true);
    expect(panes('s0')).toHaveLength(MOST_PANES);
    expect(splitPane(scope, 's0', 's0')).toBe(false);
  });

  it('gives the pane beside one removed, and goes with its last but one', () => {
    splitPane(scope, 'a', 'b', 'right');
    splitPane(scope, 'b', 'c', 'down');
    zoom('c');
    expect(removePane(scope, 'c')).toBe('a');
    expect(useSplitState.getState().zoomed).toBeNull();
    expect(removePane(scope, 'b')).toBe('a');
    expect(layoutOf(scope, 'a')).toBeNull();
    expect(removePane(scope, 'a')).toBeNull();
  });

  it('keeps a ratio within its limits, a new id in its place, and drops what is gone', () => {
    splitPane(scope, 'a', 'b', 'right');
    resizeSplit(scope, layoutOf(scope, 'a')!, [], 0.99);
    expect(layoutOf(scope, 'a')!.tree).toMatchObject({ ratio: 0.85 });
    rekeyPanes('b', 'b2');
    expect(panes('a')).toEqual(['a', 'b2']);
    splitPane(scope, 'a', 'c');
    dropPanes(scope, layoutOf(scope, 'a')!, new Set());
    expect(panes('a')).toHaveLength(3);
    dropPanes(scope, layoutOf(scope, 'a')!, new Set(['c']));
    expect(panes('a')).toEqual(['a', 'b2']);
  });
});

describe('where the panes and their lines go', () => {
  it('leaves a gap between neighbours and none at the edges', () => {
    splitPane(scope, 'a', 'b', 'right');
    splitPane(scope, 'b', 'c', 'down');
    const { tree } = layoutOf(scope, 'a')!;
    const area = { x: 0, y: 0, width: 1000, height: 600 };
    const rects = paneRects(tree, area);
    expect(rects.get('a')).toEqual({ x: 0, y: 0, width: 500 - GAP / 2, height: 600 });
    expect(rects.get('c')).toEqual({ x: 500 + GAP / 2, y: 300 + GAP / 2, width: 500 - GAP / 2, height: 300 - GAP / 2 });
    expect(dividersOf(tree, area)).toMatchObject([
      { path: [], isRow: true, line: { x: 500 - GAP / 2, y: 0, width: GAP, height: 600 } },
      { path: ['b'], isRow: false, line: { x: 500, y: 300 - GAP / 2, width: 500, height: GAP } },
    ]);
  });

  it('knows the arrows', () => {
    expect(sideOfKey('ArrowUp')).toBe('up');
    expect(sideOfKey('a')).toBeNull();
  });
});

describe('the sessions of a split', () => {
  const session = (sessionId: string, over: object = {}) => ({ sessionId, projectPath: '/demo/shop', projectId: 'p', ...over }) as any;
  const sessions = sessionsIn([{ projectPath: '/demo/shop', sessions: [session('a'), session('b'), session('t', { type: 'terminal' }), session('other', { projectId: 'q' }), session('loose', { projectId: null })] } as any]);
  const running = { exited: false } as any;

  it('drops one the computer no longer has and a terminal that ended, and keeps a stopped agent', () => {
    expect([...goneSessions(['a', 't', 'deleted', 'starting'], sessions, { starting: running })]).toEqual(['t', 'deleted']);
    expect([...goneSessions(['t'], sessions, { t: running })]).toEqual([]);
  });

  it('offers the open sessions of the same project, or folder, that are not in it', () => {
    const live = { a: running, b: running, other: running, loose: running };
    expect(addable(sessions.get('a')!, ['a'], sessions, live).map((s) => s.sessionId)).toEqual(['b']);
    expect(addable(sessions.get('loose')!, [], sessions, live).map((s) => s.sessionId)).toEqual(['a', 'b', 'other']);
  });
});
