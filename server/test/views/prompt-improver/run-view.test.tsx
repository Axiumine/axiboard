// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Improve a prompt for a session.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import { VIEWS } from '../../../src/views/prompt-improver/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { viewOf } from '../knowledge/screen';

const view = viewOf(VIEWS, 'prompt-improver.run');
const info = (over: object = {}) => ({ settings: { ...DEFAULT_SETTINGS, ...over }, defaultTemplate: DEFAULT_TEMPLATE, placeholders: [], clis: ['claude', 'codex'] });
const tree = (type = 'session') => ({ projects: [{ id: 'p1', sessions: [{ sessionId: 's1', runtime: 'codex', type, projectPath: '/work/demo' }] }] });
type Answers = Parameters<typeof createFakeLink>[0];

async function show(answers: Answers = {}, settings: object = {}) {
  const link = createFakeLink({ 'get-prompt-improver-settings': info(settings), 'get-project-tree': tree(), 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': {}, 'cancel-prompt-improvement': {}, ...answers });
  return { ...(await renderView(view, { sessionId: 's1' }, link, { width: 100, height: 30 })), link };
}

/** An answer the test gives when it wants. */
function later() {
  const waiting: ((value: unknown) => void)[] = [];
  const answer = (): Promise<unknown> => new Promise((resolve) => waiting.push(resolve));
  return { answer, give: (value: unknown) => waiting.shift()?.(value) };
}

test('a prompt is rewritten after a yes, taken back, and put into the session', async () => {
  const screen = await show({ 'improve-prompt': { ok: true, text: 'Better prompt' } });
  await screen.press('ctrl+s', 'ctrl+z');
  await screen.type('fix it');
  await screen.press('ctrl+r', 'n');
  assert.equal(screen.link.callsOf('improve-prompt').length, 0);
  await screen.press('ctrl+r', 'return');
  assert.match(await screen.frame(), /Rewritten/);
  assert.deepEqual(screen.link.callsOf('improve-prompt'), [['s1', 'fix it', { runtime: 'codex' }]]);
  await screen.press('ctrl+z', 'ctrl+s');
  assert.deepEqual(screen.link.callsOf('terminal-input'), [['s1', '\u001b[200~fix it\u001b[201~']]);
  await screen.press('escape', 'return');
  assert.ok(screen.hints().some((hint) => hint.label === 'leave'));
  await screen.destroy();
});

test('a run is stopped, and says nothing', async () => {
  const run = later();
  const screen = await show({ 'improve-prompt': run.answer }, { confirm: false });
  await screen.type('fix it');
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /Improving with Codex/);
  await screen.press('ctrl+x');
  await screen.run(() => run.give({ ok: false, cancelled: true }));
  assert.equal(screen.link.callsOf('cancel-prompt-improvement').length, 1);
  assert.doesNotMatch(await screen.frame(), /Error/);
  await screen.destroy();
});

test('a text changed during the run is replaced only on a yes', async () => {
  const run = later();
  const screen = await show({ 'improve-prompt': run.answer }, { confirm: false });
  await screen.type('fix');
  await screen.press('ctrl+r');
  await screen.type(' it');
  await screen.run(() => run.give({ ok: true, text: 'Better' }));
  assert.match(await screen.frame(), /Replace your text\?/);
  await screen.press('n');
  assert.doesNotMatch(await screen.frame(), /Rewritten/);
  await screen.press('ctrl+r');
  await screen.type('!');
  await screen.run(() => run.give({ ok: true, text: 'Better' }));
  await screen.press('y');
  assert.match(await screen.frame(), /Rewritten/);
  await screen.destroy();
});

test('a run that fails says why', async () => {
  let turn = 0;
  const answer = () => {
    turn += 1;
    if (turn === 3) throw new Error('lost');
    return turn === 1 ? { ok: false, error: 'CLI not found' } : { ok: false };
  };
  const screen = await show({ 'improve-prompt': answer }, { confirm: false });
  await screen.type('fix it');
  for (const said of [/CLI not found/, /could not be improved/, /lost/]) {
    await screen.press('ctrl+r');
    assert.match(await screen.frame(), said);
  }
  await screen.destroy();
});

test('a session it cannot take sends to the settings', async () => {
  const screen = await show({ 'get-project-tree': tree('terminal') });
  assert.match(await screen.frame(), /Press p/);
  await screen.press('p');
  assert.equal(screen.place().viewId, 'prompt-improver.settings');
  await screen.destroy();
  const gone = await show({ 'get-project-tree': { projects: [] } });
  assert.match(await gone.frame(), /Press p/);
  await gone.destroy();
});

test('a session that cannot be read says why', async () => {
  const link = createFakeLink({ 'get-prompt-improver-settings': info() });
  const screen = await renderView(view, {}, link);
  assert.match(await screen.frame(), /No answer for get-project-tree/);
  await screen.destroy();
});

test('a session that does not say its CLI leaves the choice to the computer', async () => {
  const bare = { projects: [{ id: 'p1', sessions: [{ sessionId: 's1', type: 'session', projectPath: '/work/demo' }] }] };
  const screen = await show({ 'get-project-tree': bare, 'improve-prompt': { ok: true, text: 'Better' } }, { confirm: false });
  await screen.type('fix it');
  await screen.press('ctrl+r');
  assert.deepEqual(screen.link.callsOf('improve-prompt'), [['s1', 'fix it', {}]]);
  await screen.destroy();
});
