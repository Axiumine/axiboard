// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/agent-setup/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';

const [REVIEW] = VIEWS;
const CHANGES = { ok: true, project: 'demo', hash: 'h1', files: [{ path: '.mcp.json', status: 'added', reordered: false, lines: [{ sign: '+', text: 'server', line: 1 }] }] };

async function open(t: TestContext, link: FakeLink, target: ViewTarget = { projectId: 'p1' }): Promise<Rendered> {
  assert.ok(REVIEW);
  const view = await renderView(REVIEW, target, link, { width: 120 });
  t.after(view.destroy);
  return view;
}

test('the changes, and marking them after a yes', async (t) => {
  const link = createFakeLink({ 'get-agent-setup-changes': CHANGES, 'accept-agent-setup': { ok: true } });
  const view = await open(t, link);
  const frame = await view.frame();
  for (const text of ['demo', '.mcp.json added', '+ 1  server', 'Secret values are hidden.']) assert.ok(frame.includes(text), text);
  await view.press('m');
  assert.ok((await view.frame()).includes('Mark as reviewed?'));
  await view.press('n');
  assert.deepEqual(link.callsOf('accept-agent-setup'), []);
  await view.run(() => view.hosts.navigation.navigation.open('other.view', {}));
  await view.press('m', 'y', 'return');
  assert.deepEqual(link.callsOf('accept-agent-setup'), [['p1', 'h1']]);
  assert.equal(view.place().viewId, 'agent-setup.review');
});

test('a setup that changed is read again, and a refusal is said', async (t) => {
  const link = createFakeLink({ 'get-agent-setup-changes': CHANGES, 'accept-agent-setup': { ok: false, error: 'CHANGED' } });
  const view = await open(t, link);
  await view.press('m', 'y', 'return');
  assert.ok((await view.frame()).includes('It changed again'));
  assert.equal(link.callsOf('get-agent-setup-changes').length, 2);
  link.answer('accept-agent-setup', { ok: false, error: 'Read only.' });
  await view.press('m', 'y', 'return');
  assert.ok((await view.frame()).includes('Not marked as reviewed: Read only.'));
});

test('with nothing changed there is nothing to mark', async (t) => {
  const link = createFakeLink({ 'get-agent-setup-changes': { ...CHANGES, files: [] } });
  const view = await open(t, link, {});
  assert.ok((await view.frame()).includes('Nothing has changed since you last reviewed it.'));
  assert.ok(!view.hints().some(({ label }) => label === 'mark reviewed'));
  assert.deepEqual(link.callsOf('get-agent-setup-changes'), [['']]);
});

const file = (path: string, status: string) => ({ path, absolute: `/work/demo/${path}`, status, reordered: false, lines: [] });

test('o opens a changed file, where its hidden parts are read; a removed one and a folder are not offered', async (t) => {
  const files = [file('.mcp.json', 'added'), file('old.md', 'removed'), file('skills/', 'added'), file('CLAUDE.md', 'changed')];
  const link = createFakeLink({ 'get-agent-setup-changes': { ...CHANGES, files } });
  const view = await open(t, link);
  await view.press('o');
  const [asked] = view.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.title), ['.mcp.json', 'CLAUDE.md']);
  await view.run(() => asked?.kind === 'pick' && asked.answer(null));
  assert.equal(view.place().viewId, 'agent-setup.review');
  await view.press('o');
  await view.run(() => {
    const [again] = view.hosts.dialogs.asked.get();
    if (again?.kind === 'pick') again.answer('/work/demo/CLAUDE.md');
  });
  assert.deepEqual(view.place(), { viewId: 'files.editor', target: { projectId: 'p1', focusOn: { filePath: '/work/demo/CLAUDE.md', panel: '1' } } });
});

test('one changed file is opened at once, and with none there is no such key', async (t) => {
  const view = await open(t, createFakeLink({ 'get-agent-setup-changes': CHANGES }));
  await view.press('o');
  assert.equal(view.place().viewId, 'files.editor');
  const removed = await open(t, createFakeLink({ 'get-agent-setup-changes': { ...CHANGES, files: [file('old.md', 'removed')] } }));
  assert.ok(!removed.hints().some(({ label }) => label === 'open file'));
});
