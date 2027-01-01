// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { isRecord } from '@axiboard/shared/is-record';
import type { ViewTarget } from '../../../src/ui/contract';
import { chatDraft } from '../../../src/ui/drafts';
import { VIEWS } from '../../../src/views/installers/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { BETA, DATA, SESSION_ANSWERS } from './fixtures';

const [LIST] = VIEWS;
const OK = { ok: true };
const ANSWERS: Answers = { ...SESSION_ANSWERS, 'get-installers': DATA, 'get-installer-prompt': { prompt: 'go' }, 'terminal-input': null, 'run-installer': OK, 'cancel-installer': OK, 'delete-installer': OK, 'set-installer-settings': OK };

async function open(t: TestContext, link: FakeLink, target: ViewTarget = { sessionId: 'live' }): Promise<Rendered> {
  assert.ok(LIST);
  const view = await renderView(LIST, target, link, { width: 120 });
  t.after(view.destroy);
  return view;
}

const linkWith = (over: Answers = {}): FakeLink => createFakeLink({ ...ANSWERS, ...over }, { computer: { 'save-installer': OK } });

test('the list, the entry under the cursor and the session', async (t) => {
  const view = await open(t, linkWith());
  const frame = await view.frame();
  for (const text of ['Session: live · Codex', 'All', 'Agents', 'Alpha', 'Beta', 'Does things.']) assert.ok(frame.includes(text), text);
  await view.press('down');
  assert.ok((await view.frame()).includes('Does others.'));
  await view.press('right');
  assert.ok(!(await view.frame()).includes('Alpha'));
});

test('Insert, Run and Run in background', async (t) => {
  const link = linkWith();
  const view = await open(t, link);
  await view.press('i');
  assert.equal(view.place().viewId, 'terminal.live');
  await view.press('r');
  assert.ok((await view.frame()).includes('Run the install of Alpha?'));
  const typed = link.callsOf('terminal-input').length;
  await view.press('y');
  // A command runs: one letter does not start it.
  assert.equal(link.callsOf('terminal-input').length, typed);
  await view.press('return');
  await view.run(() => delay(150));
  assert.equal(link.callsOf('terminal-input').length, 3);
  await view.press('b');
  assert.ok((await view.frame()).includes('Install Alpha in the background?'));
  await view.press('y', 'return');
  assert.deepEqual(link.callsOf('run-installer'), [['a', { sessionId: 'live', cli: 'codex' }]]);
});

test('a running install is cancelled, an entry deleted and its link copied', async (t) => {
  const running = { status: 'running', cli: 'claude', folder: 'demo', summary: '', startedAt: 1, endedAt: null };
  const link = linkWith({ 'get-installers': { ...DATA, runs: { a: running } } });
  const view = await open(t, link);
  await view.press('b');
  assert.deepEqual(link.callsOf('cancel-installer'), [['a']]);
  await view.press('d', 'y');
  assert.deepEqual(link.callsOf('delete-installer'), [['a']]);
  await view.press('c');
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
});

test('the session is picked when the view has none', async (t) => {
  const link = linkWith();
  const view = await open(t, link, {});
  assert.ok((await view.frame()).includes('No session chosen (o)'));
  await view.press('i', 'escape');
  assert.deepEqual(link.callsOf('get-installer-prompt'), []);
  await view.press('o');
  await view.type('live');
  await view.press('return');
  assert.ok((await view.frame()).includes('Session: live · Codex'));
  await view.press('i');
  assert.equal(link.callsOf('terminal-input').length, 1);
});

test('Enter offers every way, and settings are a list', async (t) => {
  const link = linkWith();
  const view = await open(t, link);
  await view.press('return');
  assert.ok((await view.frame()).includes('Run in background'));
  await view.press('return');
  assert.equal(link.callsOf('terminal-input').length, 1);
  await view.press('s', 'return', 'return');
  assert.deepEqual(link.callsOf('set-installer-settings'), [[{ confirm: true }]]);
});

test('the right side takes the keyboard with Tab', async (t) => {
  const view = await open(t, linkWith());
  await view.press('tab', 'down', 'tab', 'down');
  assert.ok((await view.frame()).includes('Does others.'));
});

test('an entry is added and one changed, in a form', async (t) => {
  const link = linkWith();
  const view = await open(t, link);
  await view.press('a');
  assert.ok((await view.frame()).includes('Add an installer'));
  await view.type('https://example.org/c');
  await view.press('tab');
  await view.type('New.');
  await view.press('tab');
  await view.type('Tools');
  await view.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-installer'), [[null, { url: 'https://example.org/c', description: 'New.', category: 'Tools' }]]);
  assert.ok((await view.frame()).includes('Alpha'));
  await view.press('e');
  assert.ok((await view.frame()).includes('Edit Alpha'));
  await view.press('escape');
  assert.ok((await view.frame()).includes('Beta'));
  await view.press('e', 'ctrl+s');
  assert.deepEqual(link.callsOf('save-installer')[1], ['a', { url: 'https://example.org/a', description: 'Does things.', category: 'Tools' }]);
});

test('an empty list says what to do, and offers no entry', async (t) => {
  const view = await open(t, linkWith({ 'get-installers': { ...DATA, installers: [] } }));
  const frame = await view.frame();
  // The line wraps in the list's side.
  assert.ok(frame.includes('No installers.'));
  assert.ok(frame.includes('No installer selected'));
  assert.ok(!view.hints().some(({ label }) => label === 'insert'));
});

test('the filter looks in the description too', async (t) => {
  const view = await open(t, linkWith());
  await view.press('/');
  await view.type('others');
  const frame = await view.frame();
  assert.ok(frame.includes('Beta') && !frame.includes('Alpha'));
});

test('what is typed in the form of an installer is not lost unasked', async (t) => {
  const link = linkWith();
  const view = await open(t, link);
  await view.press('a');
  await view.type('https://example.org/c');
  await view.press('escape');
  assert.ok((await view.frame()).includes('your changes to an installer'));
  await view.press('n');
  assert.ok((await view.frame()).includes('Add an installer'));
  await view.press('escape', 'y');
  assert.ok((await view.frame()).includes('Alpha'));
  assert.deepEqual(link.callsOf('save-installer'), []);
});

test('"f" ticks several categories, which stay as one tab', async (t) => {
  const view = await open(t, linkWith());
  await view.press('f', 'down', 'return', 'up', 'return');
  assert.ok(!(await view.frame()).includes('Alpha'));
  await view.press('f', 'down', 'down', 'return', 'up', 'up', 'return');
  assert.match(await view.frame(), /2 categories[\s\S]*Alpha[\s\S]*Beta/);
  await view.press('f', 'escape');
  assert.match(await view.frame(), /2 categories/);
  // A click on the tab of the several changes nothing; left of it is All.
  await view.click('2 categories');
  assert.match(await view.frame(), /2 categories/);
  await view.press('left');
  assert.doesNotMatch(await view.frame(), /2 categories/);
  await view.press('right');
  assert.ok(!(await view.frame()).includes('Alpha'));
  await view.press('f', 'down', 'return', 'up', 'return');
  assert.ok((await view.frame()).includes('Alpha'));
});

test('with one category shown, a new entry starts in it, and one saved elsewhere comes into sight', async (t) => {
  let saved = '';
  const gamma = (): unknown => ({ ...DATA, installers: [...DATA.installers, { ...BETA, id: 'c', name: 'Gamma', category: saved }] });
  const computer = {
    'save-installer': (_id: unknown, fields: unknown) => {
      saved = String(isRecord(fields) ? fields['category'] : '');
      return OK;
    },
  };
  const link = createFakeLink(ANSWERS, { computer });
  const view = await open(t, link);
  await view.press('f', 'down', 'return', 'up', 'return');
  await view.press('a');
  await view.type('https://example.org/c');
  await view.press('tab');
  await view.type('New.');
  await view.press('tab');
  await view.type('X');
  link.answer('get-installers', gamma);
  await view.press('ctrl+s');
  // The field started with the category shown; what was typed made it another.
  assert.match(saved, /Agents/);
  assert.notEqual(saved, 'Agents');
  assert.match(await view.frame(), /2 categories[\s\S]*Beta[\s\S]*Gamma/);
});

test('a plain terminal has the prompt copied', async (t) => {
  const link = linkWith();
  const view = await open(t, link, { sessionId: 'shell' });
  await view.press('p');
  assert.equal(link.callsOf('get-installer-prompt').length, 1);
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
});

test('from the Chat, Insert writes the prompt in the message box of that session only', async (t) => {
  const link = linkWith();
  const view = await open(t, link, { sessionId: 'live', focusOn: { from: 'chat' } });
  await view.press('i');
  assert.equal(view.hosts.stores.drafts.read(chatDraft('live')), 'go');
  assert.equal(view.place().viewId, 'sessions.chat');
  assert.deepEqual(link.callsOf('terminal-input'), []);
  const other = await open(t, link, { sessionId: 'idle', focusOn: { from: 'chat' } });
  await other.press('o');
  await other.type('live');
  await other.press('return', 'i');
  assert.equal(other.hosts.stores.drafts.read(chatDraft('live')), '');
  assert.equal(link.callsOf('terminal-input').length, 1);
});
