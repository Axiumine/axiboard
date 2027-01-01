// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens: off, not answering, or served, with how to reach it from another computer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderView } from '../../support/render-view';
import { createFakeLink } from '../../support/fake-link';
import { VIEWS } from '../../../src/views/knowledge/index';
import { folder, status, viewOf } from './screen';

const SERVED = { ok: true, enabled: true, reachable: true, port: 9749, url: 'http://127.0.0.1:9749/?project=demo&workspace=galaxy' };

async function lens(answer: unknown, state = status()) {
  const link = createFakeLink({ 'get-knowledge-status': state, 'set-knowledge-config': {} }, { computer: { 'knowledge-lens': answer } });
  const screen = await renderView(viewOf(VIEWS, 'knowledge.graph'), { projectId: 'p1', focusOn: { tab: 'lens' } }, link, { width: 120, height: 45 });
  return { ...screen, link };
}

test('a Lens that is off is turned on after a yes that says what it is', async () => {
  const screen = await lens({ ok: true, enabled: false, reachable: false, port: 9749, url: 'http://127.0.0.1:9749/' });
  assert.match(await screen.frame(), /The Lens is off/);
  await screen.press('t', 'escape', 't');
  assert.match(await screen.frame(), /Turn the Lens on\?/);
  await screen.press('y', 'return');
  assert.deepEqual(screen.link.callsOf('set-knowledge-config'), [['ui_enabled', 'true']]);
  await screen.destroy();
});

test('a Lens that does not answer says its port, and is looked for again', async () => {
  const screen = await lens({ ok: true, enabled: true, reachable: false, port: 9749, url: 'http://127.0.0.1:9749/' });
  assert.match(await screen.frame(), /not answering on port 9749/);
  await screen.press('r');
  assert.equal(screen.link.callsOf('knowledge-lens').length, 2);
  await screen.destroy();
});

test('a served Lens gives its address and the ssh line, to copy, and another workspace', async () => {
  const screen = await lens(SERVED);
  const frame = await screen.frame();
  assert.ok(frame.includes(SERVED.url), frame);
  assert.match(frame, /ssh -L 9749:127\.0\.0\.1:9749/);
  assert.match(frame, /The Lens has no login/);
  assert.doesNotMatch(frame, /not indexed yet/);
  await screen.press('y');
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  await screen.press('c', 'w', 'escape', 'w', 'down', 'return');
  assert.deepEqual(
    screen.link.callsOf('knowledge-lens').map((params) => params[2]),
    ['galaxy', 'explore'],
  );
  await screen.destroy();
});

test('a folder with no graph opens the Lens on its list, and one that cannot be reached says why', async () => {
  const screen = await lens(SERVED, status({ folders: [folder({ indexed: false })] }));
  assert.match(await screen.frame(), /not indexed yet: the Lens opens on its own project list/);
  await screen.destroy();
  const failed = await lens({ error: 'no program' });
  assert.match(await failed.frame(), /could not be reached: no program/);
  await failed.destroy();
});
