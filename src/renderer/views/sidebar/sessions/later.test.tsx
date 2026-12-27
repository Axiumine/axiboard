// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab with sessions set aside: they leave their folders for one last list, but not during a search.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakeEnv, folderData, sessionData } from './sessions-fixtures.scenarios';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));

import { sessionsLater } from '../../../state/session-later';
import { withLater } from './later';
import type { ShownModel } from './later';
import { flatModel, projectsModel } from './model';
import { initialsOf } from './ui-state';

const later = { until: '2026-06-16T09:00:00.000Z', note: '' };
const folders = () => [folderData('/work/demo', [sessionData('a'), sessionData('b')]), folderData('/work/shop', [sessionData('c', { slug: 's' }), sessionData('d', { slug: 's' })])];
const idsIn = (list: ShownModel['later'] | null) => [...(list?.visible ?? []), ...(list?.older ?? [])].map((item) => item.id);
const inFolders = (model: ShownModel) => (model.folders ?? []).map((folder) => [folder.title, idsIn(folder.list)]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  fakeEnv.reset();
  sessionsLater.set({ isOn: true, bySession: { a: later, c: later, d: later } });
});
afterEach(() => {
  vi.useRealTimers();
  sessionsLater.set({ isOn: false, bySession: {} });
});

test('those set aside are in a list after the folders, each naming its own; a folder left with none stays', () => {
  const model = withLater(folders(), true, projectsModel);
  expect(inFolders(model)).toEqual([
    ['/work/demo', ['si-b']],
    ['/work/shop', []],
  ]);
  expect(idsIn(model.later)).toEqual(['si-a', 'slug-s']);
  expect(model.later?.visible.map((item) => (item.kind === 'session' ? item.folderLabel : item.folder))).toEqual(['work/demo', 'work/shop']);
  expect(model.sortedOrder.map((entry) => entry.projectPath)).toEqual(['/work/demo', '/work/shop', 'later']);
  expect(model.shown.map((session) => session.sessionId)).toEqual(['b', 'a', 'c', 'd']);
  expect(['si-a', 'si-b', 'si-d', 'slug-s'].every((id) => model.ids.has(id))).toBe(true);
  expect(['ph-later', 'older-later', 'slug-s', 'older-project-_work_demo'].every((key) => model.keys.has(key))).toBe(true);
  expect(initialsOf(model).collapsed.get('slug-s')).toBe(true);
});

test('the flat list leaves them out too', () => {
  const model = withLater(folders(), true, flatModel);
  expect([idsIn(model.flat), idsIn(model.later)]).toEqual([['si-b'], ['si-a', 'slug-s']]);
});

test('with none set aside, during a search, and when the filters leave them out, there is no such list', () => {
  fakeEnv.searchMatchIds = new Set(['a']);
  expect(withLater(folders(), true, projectsModel).later).toBeUndefined();
  fakeEnv.searchMatchIds = null;
  fakeEnv.sessionListPrefs.status = 'running';
  expect(withLater(folders(), true, projectsModel).later).toBeUndefined();
  fakeEnv.reset();
  sessionsLater.set({ isOn: true, bySession: {} });
  const all = folders();
  const make = vi.fn(projectsModel);
  expect(withLater(all, false, make).later).toBeUndefined();
  expect(make).toHaveBeenCalledWith(all, false);
});
