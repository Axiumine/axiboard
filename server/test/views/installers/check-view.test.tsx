// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/installers/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';

const CHECK = VIEWS[1];
const PARTS = ['git', 'gh', 'glab', 'slow'].map((id) => ({ id, label: id.toUpperCase() }));
const ROWS: Record<string, unknown> = {
  git: { id: 'git', label: 'GIT', state: 'ok', text: 'Fine.' },
  gh: { id: 'gh', label: 'GH', state: 'fix', text: 'Sign in.', command: 'gh auth login' },
  glab: { id: 'glab', label: 'GLAB', state: 'optional', text: 'Not needed.' },
  slow: new Promise(() => undefined),
};

test('each part with its state, the command to copy, and a new check', async (t) => {
  const link = createFakeLink({ 'get-installation-parts': PARTS, 'check-installation-part': (id: string) => ROWS[id] });
  assert.ok(CHECK);
  const view = await renderView(CHECK, {}, link, { width: 120 });
  t.after(view.destroy);
  const frame = await view.frame();
  for (const text of ['Checking… 3 of 4.', '1 thing needs attention: GH.', 'In order', 'Needs attention', 'Optional', 'Fine.']) assert.ok(frame.includes(text), text);
  assert.ok(!view.hints().some(({ label }) => label === 'copy command'));
  await view.press('down');
  assert.ok((await view.frame()).includes('gh auth login'));
  await view.press('c');
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
  await view.press('end', 'r', 'tab', 'tab');
  assert.equal(link.callsOf('check-installation-part').length, 8);
});

test('a computer that cannot check itself says so', async (t) => {
  assert.ok(CHECK);
  const view = await renderView(CHECK, {}, createFakeLink({ 'get-installation-parts': { error: 'Not here.' } }));
  t.after(view.destroy);
  assert.ok((await view.frame()).includes('Error: Not here.'));
});

test('l shows the log', async (t) => {
  assert.ok(CHECK);
  const view = await renderView(CHECK, {}, createFakeLink({ 'get-installation-parts': [], 'check-installation-part': null }));
  t.after(view.destroy);
  await view.press('l');
  assert.equal(view.place().viewId, 'installers.log');
});
