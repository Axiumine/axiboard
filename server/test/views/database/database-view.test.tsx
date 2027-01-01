// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The database on screen: compacting it, and deleting a project's old data after asking.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/database/index';
import { createFakeLink, type Answers } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { fails } from '../processes/support';

function viewOf(id: string): ViewDefinition {
  const view = VIEWS.find((one) => one.id === id);
  assert.ok(view);
  return view;
}

const upkeep = viewOf('database.upkeep');
const projectData = viewOf('database.project-data');
const SIZE = { width: 130, height: 40 };
const old = { actions: 3, sessions: 1, reviews: 0, jobs: 0, phases: 2, todos: 0 };

const answers = (patch: Answers = {}): Answers => ({
  'get-database-space': { bytes: 10 * 1024 ** 2, freeBytes: 0, parts: [], compacting: false },
  'compact-database': { before: 2048, after: 1024 },
  'get-project-data': { bytes: 2048, old },
  'delete-old-project-data': { deleted: old, canCompact: true },
  ...patch,
});

const shown = (view: ViewDefinition, patch: Answers = {}, target: ViewTarget = { projectId: 'p1' }): Promise<Rendered> => renderView(view, target, createFakeLink(answers(patch)), SIZE);

const has = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text} is not on screen:\n${frame}`);
};

test('the size of the database, and compacting it', async () => {
  const screen = await shown(upkeep);
  await has(screen, '10 MB.', 'Compacting gives it back');
  await screen.press('c');
  await has(screen, 'It took 2 KB, now 1 KB.');
  assert.equal(screen.hosts.link.callsOf('compact-database').length, 1);
  await screen.destroy();
});

test('a database being compacted offers no second time, and a refusal says why', async () => {
  const busy = await shown(upkeep, { 'get-database-space': { bytes: 1024, freeBytes: 0, parts: [], compacting: true } });
  await has(busy, 'Compacting…');
  await busy.press('c');
  assert.deepEqual(busy.hosts.link.callsOf('compact-database'), []);
  await busy.destroy();
  const refused = await shown(upkeep, { 'compact-database': { error: 'busy' } });
  await refused.press('c');
  await has(refused, 'It was not compacted. busy');
  await refused.destroy();
});

test('old data is chosen, asked about, deleted, and the file compacted', async () => {
  const screen = await shown(projectData);
  await has(screen, 'About 2 KB of the database');
  await screen.press('d');
  await has(screen, 'Older than', 'Activity: 3 actions in 1 session', 'Software factory: nothing that old');
  await screen.press('left', 'tab', 'space', 'ctrl+s');
  await has(screen, 'Delete what is from before', '2 phases.');
  await screen.press('y');
  const [call] = screen.hosts.link.callsOf('delete-old-project-data');
  assert.deepEqual([call?.[0], call?.[2]], ['p1', ['plan']]);
  await has(screen, 'Deleted 3 actions in 1 session, 2 phases.');
  await screen.press('c');
  await has(screen, 'It took 2 KB, now 1 KB.');
  await screen.destroy();
});

test('nothing chosen deletes nothing, a no keeps the form, escape closes it', async () => {
  const screen = await shown(projectData, { 'get-project-data': { bytes: 1, old: { ...old, actions: 0, phases: 0 } } });
  await screen.press('d', 'ctrl+s');
  await has(screen, 'Nothing that old is chosen.');
  screen.hosts.link.answer('get-project-data', { bytes: 1, old });
  await screen.press('escape');
  assert.ok(!(await screen.frame()).includes('Older than'));
  await screen.press('d', 'right', 'ctrl+s', 'n');
  assert.deepEqual(screen.hosts.link.callsOf('delete-old-project-data'), []);
  await has(screen, 'Older than');
  await screen.destroy();
});

test('says when the old data could not be counted', async () => {
  const screen = await shown(projectData, { 'get-project-data': (_project: unknown, day: unknown) => (day === null ? { bytes: 1, old: null } : fails('locked')()) });
  await screen.press('d');
  await has(screen, 'Error: locked', 'Activity: counting…');
  await screen.destroy();
});

test("a day of one's own is written, and one that is not a day is refused", async () => {
  const screen = await shown(projectData);
  await screen.press('d', 'right', 'right', 'right', 'tab');
  await has(screen, 'A day…', 'YYYY-MM-DD');
  await screen.type('x');
  await screen.press('ctrl+s');
  await has(screen, 'Write a day as YYYY-MM-DD');
  await screen.press('backspace', 'ctrl+s');
  await has(screen, 'Delete what is from before');
  await screen.press('n');
  await screen.destroy();
});

test("the history can be downloaded first, in the form's place", async () => {
  const screen = await shown(projectData, { 'get-activity-settings': { error: 'No index' } });
  await screen.press('d');
  await has(screen, 'ctrl+o downloads the history first');
  await screen.press('ctrl+o');
  await has(screen, 'No index');
  assert.ok(!(await screen.frame()).includes('Older than'));
  await screen.destroy();
  const old = await renderView(projectData, { projectId: 'p1' }, createFakeLink(answers(), { missing: ['prepare-history-download'] }), SIZE);
  await old.press('d');
  await has(old, 'This cannot be undone.');
  await old.press('ctrl+o');
  await has(old, 'Older than');
  await old.destroy();
});

test('asked for from the settings of a project, the form is open at once', async () => {
  const screen = await shown(projectData, {}, { projectId: 'p1', focusOn: { delete: 'old' } });
  await has(screen, 'Older than', 'This cannot be undone.');
  await screen.destroy();
});
