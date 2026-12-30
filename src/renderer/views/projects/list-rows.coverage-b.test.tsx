// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the project list that are in the rendered list (list-rows.ts, "live" rows): what a change of a row asks the list to
// draw, over a stand-in for the list's model.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const model = vi.hoisted(() => ({
  live: new Set<string>(),
  data: { runningCount: 0 },
  changes: new Array<Record<string, unknown>>(),
}));

vi.mock('./list-model', () => ({
  liveRowId: (row: Element) => (model.live.has(instance(row, HTMLElement).dataset.projectId ?? '') ? instance(row, HTMLElement).dataset.projectId : null),
  updateListRow: (_id: string, change: (data: Record<string, unknown>) => Record<string, unknown>) => {
    model.changes.push(change(model.data));
    return true;
  },
  batchListUpdates: <T,>(fn: () => T): T => fn(),
  renderDetached: vi.fn(),
}));
vi.mock('./list-render', () => ({ renderProjectList: vi.fn() }));

import { setListEnv, setStandIns } from './list-env';
import type { ListEnv } from './list-env';
import { applyProjectSubline, syncProjectSide, updateProjectTaskIndicator } from './list-rows';
import type { PProject } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import { instance } from '../../../../testing/must';

const project = partly<PProject>({ id: 'p1', name: 'Shop', root: '/demo/shop', tracks: [] });
let restore: ListEnv;
let tasks = 0;

function liveRow(): HTMLElement {
  const row = document.createElement('div');
  row.dataset.projectId = 'p1';
  return row;
}

beforeEach(() => {
  model.live = new Set(['p1']);
  model.data = { runningCount: 0 };
  model.changes = [];
  tasks = 0;
  const values: Record<string, unknown> = {
    stateDot: () => '<i></i>',
    runningTasksFor: () => tasks,
    projectSessionsAll: () => [],
    fileContent: () => '',
    groupState: () => 'idle',
    archivedCounts: () => ({ phasesDone: 0, phases: 0, todos: 0 }),
    sessionEventTime: () => 0,
  };
  restore = setListEnv(new Proxy(partly<ListEnv>({}), { get: (_t, name) => values[String(name)] ?? vi.fn() }));
});

afterEach(() => {
  setListEnv(restore);
  setStandIns(null);
});

describe('a row of the rendered list', () => {
  test('its side has a status for a state it shows, for running sessions, for running tasks, and for none of them', () => {
    syncProjectSide(liveRow(), project, 'attention');
    syncProjectSide(liveRow(), project, 'done');
    model.data = { runningCount: 2 };
    syncProjectSide(liveRow(), project, 'done');
    model.data = { runningCount: 0 };
    tasks = 1;
    syncProjectSide(liveRow(), project, 'done');
    tasks = 0;
    syncProjectSide(liveRow(), project, 'done');
    expect(model.changes.map((change) => change.hasStatus)).toEqual([true, false, true, true, false]);
    expect(model.changes.every((change) => change.dotHtml === '<i></i>')).toBe(true);
  });

  test('its task badge is the count of running tasks, and its side is synced after', () => {
    const sync = vi.fn();
    setStandIns((name) => (name === 'syncProjectSide' ? sync : undefined));
    tasks = 3;
    const row = liveRow();
    updateProjectTaskIndicator(row, project);
    expect(model.changes).toEqual([{ taskCount: 3 }]);
    expect(sync).toHaveBeenCalledWith(row, project);
  });

  test('its second line is rewritten from the project', () => {
    applyProjectSubline(liveRow(), project);
    expect(model.changes).toHaveLength(1);
    expect(model.changes[0]).toMatchObject({ subline: unchecked<string>(expect.any(String)), stats: unchecked<unknown[]>(expect.any(Array)) });
  });
});
