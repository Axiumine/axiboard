// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page gives the grid when it starts, and the files added to the project from it.
import { render } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { alerts, api, at, openPage, page, PROJECT, readAgain, settled, SOURCES } from '../../../../testing/overview-actions-world';
import { need } from '../../../../testing/need-value';
import { addFiles } from './added-files';
import { gridDeps } from './grid-deps';
import { installOverviewGrid } from './grid-island';

vi.mock('../project-page/TrackCard', () => ({ TrackCards: () => 'the tracks' }));
vi.mock('./graph-lines', () => ({ graphLines: () => '<svg/>', readGraphStyle: () => Promise.resolve() }));

const PATHS = ['/home/me/brief.pdf', '/home/me/logo.svg'];

beforeEach(() => {
  openPage();
});

test('without a page the grid does nothing, and breaks on nothing', async () => {
  expect(await gridDeps.runAction(PROJECT, { op: 'pick-task' }, { anchor: document.body, confirm: undefined, sources: [] })).toBe(false);
  expect(gridDeps.graphLines('p1', [], { rowHeight: 24, laneWidth: 12 })).toBe('');
  await expect(gridDeps.readGraphStyle('p1')).resolves.toBeUndefined();
  await expect(gridDeps.addFiles(PROJECT, PATHS)).resolves.toBeUndefined();
  const { TrackCards } = gridDeps;
  expect(render(<TrackCards project={PROJECT} />).container.childElementCount).toBe(0);
  gridDeps.newTrack(PROJECT);
  expect(page.promptNewTrack).not.toHaveBeenCalled();
});

test('the page gives the grid what it has, and does what another window of the project asks', async () => {
  const asked: ((action: unknown, sources: unknown) => void)[] = [];
  Object.assign(api, {
    onTabWindowAction: vi.fn((heard: (typeof asked)[number]) => {
      asked.push(heard);
    }),
  });
  installOverviewGrid();
  gridDeps.newTrack(PROJECT);
  expect(page.promptNewTrack).toHaveBeenCalledExactlyOnceWith(PROJECT);
  expect(gridDeps.addFiles).toBe(addFiles);
  expect(gridDeps.graphLines('p1', [], { rowHeight: 24, laneWidth: 12 })).toBe('<svg/>');
  await gridDeps.runAction(PROJECT, { op: 'open-tab', tab: 'todos' }, { anchor: document.body, confirm: undefined, sources: [] });
  expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'todos');
  at.window = { projectId: 'p1', tab: 'plan' };
  need(asked[0], 'listener')({ op: 'open-tab', tab: 'plan' }, SOURCES);
  await settled();
  expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'plan');
});

test.each([
  [{ ok: true, errors: [] }, undefined],
  [{ ok: true, errors: ['logo.svg: it is a link'] }, 'Some items could not be added:\n\nlogo.svg: it is a link'],
])('files are copied into the project, and what could not be is said (%o)', async (answer, words) => {
  openPage({ addProjectFiles: answer });
  const clear = vi.fn();
  page.filesState.mockReturnValue({ cache: { clear } });
  await addFiles(PROJECT, PATHS);
  expect(api['addProjectFiles']).toHaveBeenCalledExactlyOnceWith('p1', PATHS);
  // The Files tab, and the widgets that list them.
  expect(page.filesState).toHaveBeenCalledExactlyOnceWith(PROJECT, '/work/shop');
  expect(clear).toHaveBeenCalledOnce();
  expect(readAgain()).toEqual(['added', 'recent']);
  expect(alerts.mock.calls).toEqual(words ? [[words]] : []);
});

test.each([
  [{ ok: false, error: 'The disk is full.' }, 'The disk is full.'],
  [undefined, 'Could not add the files.'],
  [new Error('It stopped.'), 'It stopped.'],
])('files that cannot be added are said, and change nothing (%o)', async (answer, words) => {
  openPage({ addProjectFiles: answer });
  await addFiles(PROJECT, PATHS);
  expect(alerts.mock.calls).toEqual([[words]]);
  expect(readAgain()).toEqual([]);
});
