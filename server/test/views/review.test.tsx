// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a review found: nothing typed, started, stopped or lost that the user did not mean.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '@axiboard/shared/remote/dto';
import { unsavedOf } from '../../src/ui/unsaved';
import { VIEWS as ACCESS } from '../../src/views/access/index';
import { VIEWS as ALERTS } from '../../src/views/alerts/index';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { setAside } from '../../src/views/sessions/set-aside';
import { DEFAULT_CHOICES, listPreference } from '../../src/views/sessions/list-choices';
import { createFakeLink, type Answers } from '../support/fake-link';
import { V1, V2 } from './fixtures';
import { fakeDeps } from './support/fakes';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const view = (id: string) => viewIn([...ACCESS, ...ALERTS, ...SESSIONS], id);

const project: Project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };
const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [], 'get-project-tree': { projects: [project] }, 'get-projects': [] };

function note(save: Answers['save-project-file'], content = 'Old') {
  return createFakeLink({ ...store, 'read-project-file': { ok: true, content, version: V1 }, 'save-project-file': save });
}

async function writing(link: ReturnType<typeof note>) {
  const screen = await renderView(view('sessions.note'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  await screen.type(' new');
  return screen;
}

test('a note that is not saved asks before it is left, and a refused save keeps it', async () => {
  const link = note({ ok: false, error: 'disk full' });
  const screen = await writing(link);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the note']);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /disk full/);
  assert.match(await screen.frame(), /new/);
  assert.equal(link.callsOf('read-project-file').length, 1);
  await screen.destroy();
});

test('a note changed elsewhere is kept on screen, taken from the computer, or written over it', async () => {
  const changed = { ok: false, code: 'CHANGED', error: 'The file changed', version: V2 };
  const kept = note(changed);
  const screen = await writing(kept);
  // The first choice keeps the text.
  await screen.press('ctrl+s', 'return');
  assert.equal(kept.callsOf('read-project-file').length, 1);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the note']);
  kept.answer('read-project-file', { ok: true, content: 'Theirs', version: V2 });
  await screen.press('ctrl+s', 'down', 'return');
  assert.match(await screen.frame(), /Theirs/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.destroy();
  const mine = note((_root: unknown, _file: unknown, _text: unknown, version: unknown) => (version === V2 ? { ok: true } : changed));
  const over = await writing(mine);
  await over.press('ctrl+s', 'down', 'down', 'return');
  assert.deepEqual(
    mine.callsOf('save-project-file').map((call) => call[3]),
    [V1, V2],
  );
  assert.match(await over.frame(), /Saved/);
  await over.destroy();
});

test('a second ctrl+s while the computer is still starting starts nothing more', async () => {
  const slow = Promise.withResolvers<unknown>();
  const harnesses = [{ id: 'claude', label: 'Claude', enabled: true }];
  const link = createFakeLink({ ...store, 'get-harnesses': harnesses, 'get-claude-accounts': { accounts: [] }, 'get-effective-settings': {}, 'launch-session': () => slow.promise });
  const screen = await renderView(view('sessions.new'), { folder: '/r/web' }, link, { width: 100, height: 60 });
  await screen.press('ctrl+s', 'ctrl+s');
  assert.equal(link.callsOf('launch-session').length, 1);
  assert.match(await screen.frame(), /Starting…/);
  await screen.run(() => slow.resolve({ error: 'No' }));
  assert.doesNotMatch(await screen.frame(), /Starting…/);
  await screen.destroy();
});

test('the first search of the messages reads the archived sessions too', async () => {
  const open = { sessionId: 'open', projectPath: '/w', name: 'Open' };
  const old = { sessionId: 'old', projectPath: '/w', name: 'Old', archived: 1 };
  const answers = { ...store, 'get-projects': (archived: unknown) => [{ folder: 'f', projectPath: '/w', sessions: archived ? [open, old] : [open] }], 'search-session-ids': ['old'] };
  const link = createFakeLink(answers, { missing: ['search-sessions', 'get-session-previews', 'get-sessions-later', 'get-session-pull-requests', 'list-pending-diffs', 'get-changed-sessions'] });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 120 });
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, where: 'last' }));
  await screen.press('f');
  await screen.type('word');
  await screen.run(() => new Promise((done) => setTimeout(done, 500)));
  await screen.press('return');
  assert.deepEqual(link.callsOf('search-session-ids'), [['word', ['open', 'old']]]);
  await screen.destroy();
});

test('stopping a session set aside starts on No', async () => {
  const deps = fakeDeps({ 'set-session-later': { ok: true }, 'stop-session': { ok: true } }, ['2027-01-01T00:00:00.000Z', '', false]);
  await setAside(deps, { sessionId: 's', projectPath: '/w' }, { running: true, now: new Date('2026-12-29T00:00:00Z') });
  const asked = deps.dialogs.asked.find((one) => one.kind === 'confirm');
  assert.equal(asked?.asked['danger'], true);
  assert.equal(deps.link.callsOf('stop-session').length, 0);
});

test('a pairing code ends when its view is left', async () => {
  const computer = {
    'remote-access-status': { enabled: true, running: true, port: 1, clients: [], addresses: [] },
    'remote-access-list-devices': [],
    'remote-access-start-pairing': { link: 'axiboard://x', expiresAt: Date.now() + 60_000 },
    'remote-access-cancel-pairing': true,
  };
  const link = createFakeLink({}, { computer });
  const screen = await renderView(view('access.phone'), {}, link, { width: 120, height: 50 });
  await screen.press('a');
  assert.equal(link.callsOf('remote-access-cancel-pairing').length, 0);
  await screen.destroy();
  await wait(10);
  assert.equal(link.callsOf('remote-access-cancel-pairing').length, 1);
});

test('the list of questions and the details of one take the arrows in turn', async () => {
  const ask = (id: string) => ({ id, title: `Question ${id}`, from: 'An agent', details: [{ label: 'Command', value: Array.from({ length: 60 }, (_, line) => `line ${line} of ${id}`).join('\n') }], expiresAt: Date.now() + 60_000 });
  const link = createFakeLink({ 'get-confirmations': [ask('a'), ask('b')], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), {}, link, { width: 100, height: 20 });
  await screen.press('end');
  assert.match(await screen.frame(), /counts as a no/);
  await screen.press('tab', 'down');
  assert.match(await screen.frame(), /line 0 of b/);
  await screen.press('tab', 'n');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['b', false]]);
  await screen.destroy();
});
