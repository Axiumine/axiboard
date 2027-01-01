// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note saves itself, follows what is written elsewhere without losing what is typed, and saves on leaving.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import { AUTOSAVE_MS } from '../../src/views/sessions/note-draft';
import { VIEWS } from '../../src/views/sessions/index';
import { projectMenuOf } from '../../src/views/sessions/project-menu';
import { unsavedOf } from '../../src/ui/unsaved';
import { createFakeLink, type Answers } from '../support/fake-link';
import { V1, V10, V2 } from './fixtures';
import { fakeDeps } from './support/fakes';
import { viewIn } from './support/pick';
import { answer, notice, pause, titleOfDialog } from './screen';
import { renderView } from './support/screens';

const project: Project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };
const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [], 'get-project-tree': { projects: [project] }, 'get-projects': [] };

async function open(answers: Answers = {}) {
  const link = createFakeLink({ ...store, 'read-project-file': { ok: true, content: 'Old', version: V1 }, 'save-project-file': { ok: true, version: V2 }, ...answers });
  const screen = await renderView(viewIn(VIEWS, 'sessions.note'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  // With a page to go back to: escape has somewhere to lead.
  await screen.run(() => screen.hosts.navigation.places.set(({ top }) => ({ top, under: [{ viewId: 'plan.plan', target: {} }] })));
  return { link, screen };
}

const AFTER = AUTOSAVE_MS * 1.5;

test('what is typed is saved a moment after the typing stops, over the version read', async () => {
  const { link, screen } = await open();
  await screen.type(' new');
  await pause(screen, AFTER);
  assert.deepEqual(link.callsOf('save-project-file'), [['/r/web', 'note.md', 'Old new', V1]]);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  assert.equal(notice(screen), undefined);
  await screen.type('!');
  await pause(screen, AFTER);
  assert.deepEqual(link.callsOf('save-project-file').at(-1), ['/r/web', 'note.md', 'Old new!', V2]);
  await screen.destroy();
});

test('what is written elsewhere is taken while nothing is typed here', async () => {
  const { link, screen } = await open();
  const changed = (projectId: string) => screen.run(() => link.emit('project-note-changed', projectId, true));
  link.answer('read-project-file', { ok: true, content: 'Theirs', version: V2 });
  await changed('other');
  assert.ok(!(await screen.frame()).includes('Theirs'));
  await changed('p1');
  assert.match(await screen.frame(), /Theirs/);
  // The same version again says nothing new.
  await changed('p1');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  link.answer('read-project-file', { ok: false, error: 'gone' });
  await changed('p1');
  assert.equal(notice(screen), 'gone');
  await screen.destroy();
});

test('a change elsewhere that is undone there is no clash any more', async () => {
  const { link, screen } = await open();
  await screen.type(' mine');
  link.answer('read-project-file', { ok: true, content: 'Theirs', version: V2 });
  await screen.run(() => link.emit('project-note-changed', 'p1', true));
  link.answer('read-project-file', { ok: true, content: 'Old', version: V10 });
  await screen.run(() => link.emit('project-note-changed', 'p1', true));
  assert.ok(!(await screen.frame()).includes('The note changed'));
  await pause(screen, AFTER);
  assert.deepEqual(link.callsOf('save-project-file'), [['/r/web', 'note.md', 'Old mine', V10]]);
  await screen.destroy();
});

test('ctrl+s saves at once; after a change elsewhere it asks which of the two stays', async () => {
  const { link, screen } = await open();
  await screen.type(' new');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Saved');
  const changed = { ok: false, code: 'CHANGED', error: 'The file changed', version: V10 };
  link.answer('save-project-file', changed);
  link.answer('read-project-file', { ok: true, content: 'Theirs', version: V10 });
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'The note changed on the computer');
  await answer(screen, 'stay');
  assert.match(await screen.frame(), /The note changed on the computer: ctrl\+s/);
  await screen.press('ctrl+s');
  await answer(screen, 'theirs');
  assert.match(await screen.frame(), /Theirs/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  link.answer('save-project-file', (...given: readonly unknown[]) => (given[3] === V10 ? changed : { ok: true }));
  await screen.type('!');
  await screen.press('ctrl+s');
  link.answer('save-project-file', { ok: true });
  await answer(screen, 'mine');
  const written = link.callsOf('save-project-file').at(-1);
  assert.match(String(written?.[2]), /!/);
  assert.equal(written?.[3], V10);
  assert.equal(notice(screen), 'Saved');
  await screen.destroy();
});

test('a note read with no text and no version is saved over whatever is there', async () => {
  const { link, screen } = await open({ 'read-project-file': { ok: true }, 'save-project-file': { ok: true } });
  await screen.type('a');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-file'), [['/r/web', 'note.md', 'a']]);
  link.answer('read-project-file', { ok: true, version: V2 });
  await screen.run(() => link.emit('project-note-changed', 'p1', false));
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.destroy();
});

test('a second escape while the note is being saved does not go back twice', async () => {
  const saving = Promise.withResolvers<unknown>();
  const { link, screen } = await open({ 'save-project-file': () => saving.promise });
  await screen.run(() =>
    screen.hosts.navigation.places.set(({ top }) => ({
      top,
      under: [
        { viewId: 'plan.plans', target: {} },
        { viewId: 'plan.plan', target: {} },
      ],
    })),
  );
  await screen.type(' new');
  await screen.press('escape', 'escape');
  await screen.run(() => saving.resolve({ ok: true, version: V2 }));
  assert.equal(screen.place().viewId, 'plan.plan');
  assert.equal(link.callsOf('save-project-file').length, 1);
  await screen.destroy();
});

test('the menu of a project marks a note that has something written', () => {
  const titles = (hasNote: boolean) => projectMenuOf(fakeDeps(), { ...project, hasNote }, { live: {}, git: true, now: 0 }).map((item) => item.title);
  assert.ok(titles(true).includes('Note ●'));
  assert.ok(titles(false).includes('Note'));
});

test('a change elsewhere while typing keeps both, and saves nothing by itself', async () => {
  const { link, screen } = await open();
  await screen.type(' mine');
  link.answer('read-project-file', { ok: true, content: 'Theirs', version: V2 });
  await screen.run(() => link.emit('project-note-changed', 'p1', true));
  assert.match(await screen.frame(), /The note changed on the computer/);
  await pause(screen, AFTER);
  assert.equal(link.callsOf('save-project-file').length, 0);
  await screen.press('escape');
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await screen.destroy();
});

test('a new version of the same text is only noted', async () => {
  const { link, screen } = await open();
  await screen.type(' new');
  link.answer('read-project-file', { ok: true, content: 'Old', version: V2 });
  await screen.run(() => link.emit('project-note-changed', 'p1', true));
  await pause(screen, AFTER);
  assert.deepEqual(link.callsOf('save-project-file'), [['/r/web', 'note.md', 'Old new', V2]]);
  await screen.destroy();
});

test('a save the computer refuses as changed waits for the user, and no save runs over another', async () => {
  const { link, screen } = await open({ 'save-project-file': { ok: false, code: 'CHANGED', error: 'The file changed', version: V2 } });
  await screen.type(' new');
  await pause(screen, AFTER);
  assert.match(await screen.frame(), /The note changed on the computer/);
  assert.equal(titleOfDialog(screen), undefined);
  await screen.type('!');
  await pause(screen, AFTER);
  assert.equal(link.callsOf('save-project-file').length, 1);
  await screen.destroy();
});

test('leaving saves what is typed first; what cannot be saved is asked about', async () => {
  const { link, screen } = await open();
  await screen.type(' new');
  await screen.press('escape');
  assert.equal(link.callsOf('save-project-file').length, 1);
  assert.equal(titleOfDialog(screen), undefined);
  assert.equal(screen.place().viewId, 'plan.plan');
  await screen.destroy();
  // With nothing typed there is nothing to save.
  const clean = await open();
  await clean.screen.press('escape');
  assert.equal(clean.link.callsOf('save-project-file').length, 0);
  assert.equal(clean.screen.place().viewId, 'plan.plan');
  await clean.screen.destroy();
  const refused = await open({ 'save-project-file': { ok: false, error: 'disk full' } });
  await refused.screen.type(' new');
  await refused.screen.press('escape');
  assert.equal(notice(refused.screen), 'disk full');
  assert.equal(titleOfDialog(refused.screen), 'Leave without saving?');
  await refused.screen.destroy();
});
